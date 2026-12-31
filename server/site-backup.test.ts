import assert from 'node:assert/strict'
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { gzipSync } from 'node:zlib'

const dir = mkdtempSync(join(tmpdir(), 'wp-manage-test-'))
process.env.DATABASE_PATH = ':memory:'
process.env.WP_MANAGE_KEY_FILE = join(dir, 'key')
process.env.WP_MANAGE_SITE_BACKUP_DIR = join(dir, 'sites')

const { createArchive, verifyArchive } = await import(
  './site-backup/archive.ts'
)
const { decryptFile, encryptFile } = await import('./site-backup/encryption.ts')
const { writeBackup } = await import('./site-backup/create.ts')
const { missingPrograms } = await import('./site-backup/programs.ts')
const { backUpWhenDue } = await import('./site-backup/schedule.ts')
const { backUpInTurn, getBackupJob, startBackup, startRestore } = await import(
  './site-backup/job.ts'
)
const { readBackupSettings, saveBackupSettings, viewBackupSettings } =
  await import('./site-backup/settings.ts')
const { listBackups, localFolder, removeBackup, removeOldBackups } =
  await import('./site-backup/store.ts')
const { findNewFiles } = await import('./site-backup/restore.ts')
const { request, requestParts } = await import('./wordpress.ts')
const { db } = await import('./db.ts')
const { sites } = await import('./schema.ts')

after(() => rmSync(dir, { recursive: true, force: true }))

const site = db
  .insert(sites)
  .values({
    name: 'Example',
    // Nothing listens there.
    url: 'http://127.0.0.1:9/blog',
    username: 'admin',
    appPassword: 'secret',
    mcpUrl: 'http://127.0.0.1:9/mcp',
  })
  .returning()
  .get()

const { signal } = new AbortController()
const progress = {
  signal,
  step: () => {},
  add: () => {},
  note: () => {},
  lock: () => {},
}
const settings = {
  level: 3 as const,
  destination: 'local' as const,
  schedule: 'off' as const,
  keep: 2,
  s3: null,
  beforeUpdate: false,
  encrypt: false,
  password: '',
}

for (const level of [3, 'lzma', 'zpaq'] as const)
  test(`an archive (${level}) is read back whole, and a damaged one is refused`, async (t) => {
    if (missingPrograms().some((program) => program === level))
      return t.skip('its program is missing')
    const file = join(dir, 'archive')
    const archive = createArchive(file, level, signal)
    // Larger than one block, and one file that became shorter while it was read.
    const large = archive.open('files/large.bin', 70 * 1024 * 1024)
    for (let mb = 0; mb < 70; mb++)
      await large.write(Buffer.alloc(1024 * 1024, mb))
    await large.close()
    const short = archive.open('files/é/short.txt', 10)
    await short.write(Buffer.from('abc'))
    await short.close()
    await archive.finish({
      url: site.url,
      prefix: 'wp_',
      wordpress: '7.2',
      tables: [],
      skipped: [],
    })

    let bytes = 0
    const manifest = await verifyArchive(file, signal, (count) => {
      bytes += count
    })
    assert.equal(manifest.entries['files/é/short.txt'].size, 10)
    assert.ok(bytes > 70 * 1024 * 1024)

    const content = readFileSync(file)
    const refused = async (damaged: Buffer) => {
      writeFileSync(file, damaged)
      await assert.rejects(
        verifyArchive(file, signal, () => {}),
        /damaged/,
      )
    }
    await refused(content.subarray(0, content.length - 50))
    content[Math.floor(content.length / 2)] ^= 255
    await refused(content)
    assert.deepEqual(
      readdirSync(dir).filter((name) => /^zpaq-/.test(name)),
      [],
    )
  })

test('the oldest backups are deleted, and other files are left alone', async () => {
  const folder = localFolder(site)
  assert.ok(folder.endsWith('127.0.0.1-9-blog'))
  const names = ['01', '02', '03'].map(
    (day) => `2026-01-${day}_10-00-00Z.tar.${day === '02' ? 'xz' : 'zst'}`,
  )
  for (const name of [...names, 'notes.txt'])
    writeFileSync(join(folder, name), 'x')
  await removeOldBackups(site, 2)
  assert.deepEqual(readdirSync(folder).sort(), [
    names[1],
    names[2],
    'notes.txt',
  ])
  const { backups } = await listBackups(site)
  assert.deepEqual(
    backups.map(({ createdAt }) => createdAt),
    ['2026-01-03T10:00:00Z', '2026-01-02T10:00:00Z'],
  )
  await assert.rejects(removeBackup(site, '../../key'), /not found/)
})

test('the S3 secret stays in the server, and goes to no other address', async () => {
  const s3 = {
    endpoint: 'https://s3.test',
    region: 'auto',
    bucket: 'b',
    folder: '',
    accessKeyId: 'id',
    secretAccessKey: 'very-secret',
  }
  await saveBackupSettings({ ...settings, s3 })
  assert.doesNotMatch(JSON.stringify(viewBackupSettings()), /very-secret/)
  await saveBackupSettings({
    ...settings,
    s3: { ...s3, bucket: 'other', secretAccessKey: '' },
  })
  assert.equal(readBackupSettings().s3?.secretAccessKey, 'very-secret')
  const elsewhere = { ...s3, endpoint: 'https://x.test', secretAccessKey: '' }
  await assert.rejects(
    saveBackupSettings({ ...settings, s3: elsewhere }),
    /Enter the S3 secret key/,
  )
  await saveBackupSettings(settings)
})

test('a scheduled backup runs when the last one is too old', async () => {
  await backUpWhenDue(site)
  assert.equal(getBackupJob(), null, 'the schedule is off')
  await saveBackupSettings({ ...settings, schedule: 'daily' })
  const today = `${new Date().toISOString().slice(0, 10)}_00-00-00Z.tar.zst`
  writeFileSync(join(localFolder(site), today), 'x')
  await backUpWhenDue(site)
  assert.equal(getBackupJob(), null, 'there is one of today')
  rmSync(join(localFolder(site), today))
  await backUpWhenDue(site)
  assert.match(getBackupJob()?.error ?? '', /Cannot reach/)
})

test('a missing program is reported, and stops a backup or restore at once', async (t) => {
  const { PATH } = process.env
  await saveBackupSettings(settings)
  process.env.PATH = dir
  t.after(() => {
    process.env.PATH = PATH
  })
  assert.deepEqual(viewBackupSettings().missingPrograms, ['lzma', 'zpaq'])
  await assert.rejects(
    saveBackupSettings({ ...settings, level: 'lzma' }),
    /needs 7-Zip/,
  )
  const name = '2026-01-04_10-00-00Z.tar.zpaq'
  await startRestore(site, name, { files: true, database: true }).finished
  assert.match(getBackupJob()?.error ?? '', /needs zpaq/)

  // It was removed after the setting was saved.
  writeFileSync(join(dir, '7z'), '#!/bin/sh\n', { mode: 0o755 })
  assert.deepEqual(viewBackupSettings().missingPrograms, ['zpaq'])
  await saveBackupSettings({ ...settings, level: 'lzma' })
  rmSync(join(dir, '7z'))
  await startBackup(site).finished
  assert.match(getBackupJob()?.error ?? '', /needs 7-Zip/)
})

test('an encrypted backup opens only whole and with its password', async () => {
  const [plain, file, back] = ['plain', 'enc', 'back'].map((n) => join(dir, n))
  const block = 1024 * 1024
  for (const size of [0, 5, block, 2 * block, 2 * block + 1]) {
    writeFileSync(plain, Buffer.alloc(size, 'secret text'))
    await encryptFile(plain, file, 'correct horse', progress)
    assert.ok(!readFileSync(file).includes('secret'))
    await decryptFile(file, back, 'correct horse', progress)
    assert.ok(readFileSync(back).equals(readFileSync(plain)))
  }
  const refused = async (password: string) =>
    assert.rejects(decryptFile(file, back, password, progress), /decrypted/)
  await refused('wrong horse')
  const whole = readFileSync(file)
  // Without the last block: the one before it does not say that it is the last.
  writeFileSync(file, whole.subarray(0, 24 + 2 * (block + 16)))
  await refused('correct horse')
  const changed = Buffer.from(whole)
  changed[100] ^= 1
  writeFileSync(file, changed)
  await refused('correct horse')
})

test('encryption needs a password, which stays in the server', async () => {
  await assert.rejects(
    saveBackupSettings({ ...settings, encrypt: true }),
    /Enter a password/,
  )
  const password = 'correct horse'
  await saveBackupSettings({ ...settings, encrypt: true, password })
  await saveBackupSettings({ ...settings, encrypt: true })
  assert.equal(readBackupSettings().password, password)
  assert.doesNotMatch(JSON.stringify(viewBackupSettings()), /horse/)
  await saveBackupSettings(settings)
})

test('a restore keeps what is in a folder that the backup could not read', () => {
  const present = [
    'index.php',
    'wp-content/private/a/b.pdf',
    'wp-content/private-new.txt',
    'wp-content/new/x.php',
    'wp-content/locked.log',
    'wp-config.php',
  ]
  const skipped = new Set(['wp-content/private', 'wp-content/locked.log'])
  assert.deepEqual(findNewFiles(present, new Set(['index.php']), skipped), [
    'wp-content/private-new.txt',
    'wp-content/new/x.php',
  ])
})

test('backups that wait for the same one run after each other', async () => {
  await saveBackupSettings(settings)
  // It fails, because nothing listens there. The others still get their turn.
  const { finished } = startBackup(site)
  const options = { isLocked: true, databaseOnly: true }
  const jobs = await Promise.all([
    backUpInTurn(site, options),
    backUpInTurn(site, options),
    finished,
  ])
  assert.notEqual(jobs[0], jobs[1])
  for (const job of jobs.slice(0, 2)) assert.match(job?.error ?? '', /reach/)
})

test('an answer that breaks off or is no JSON is explained', async (t) => {
  const server = createServer((asked, response) => {
    if (asked.url?.includes('warning'))
      return response.end('<b>Warning</b>: x{"ok":true}')
    response.writeHead(200, { 'X-WPMC-Bytes': 'gzip', 'Content-Length': 1000 })
    response.write('abc', () => response.destroy())
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => server.close())
  const { port } = server.address() as AddressInfo
  const fake = { ...site, url: `http://127.0.0.1:${port}` }
  // Without a code, so a backup asks again.
  const broke = { name: 'Error', code: undefined, message: /connection.*broke/ }
  await assert.rejects(requestParts(fake, 'cut', {}), broke)
  await assert.rejects(request(fake, 'cut'), broke)
  await assert.rejects(request(fake, 'warning'), /PHP warning/)
})

test('a backup survives a full disk, and names files that became shorter', async (t) => {
  const frame = (header: object, text = '') => {
    const json = Buffer.from(JSON.stringify(header))
    const length = Buffer.alloc(4)
    length.writeUInt32BE(json.length)
    return gzipSync(Buffer.concat([length, json, Buffer.from(text)]))
  }
  let asked = 0
  const answers: Record<string, () => object | Buffer> = {
    info: () => ({
      url: site.url,
      wordpress: '7',
      prefix: 'wp_',
      tables: ['a'],
    }),
    list: () => ({ files: [['x.log', 10, 1]], folders: [], skipped: [] }),
    table: () => frame({ next: null, foreign: '' }, 'CREATE x;\n'),
    files: () =>
      asked++
        ? frame({ path: 'x.log', size: 0, length: 0, gone: true })
        : frame({ path: 'x.log', size: 10, length: 4, gone: false }, 'good'),
  }
  const server = createServer((request, response) => {
    const name = /backup\/(\w+)/.exec(request.url ?? '')?.[1] ?? ''
    const answer = answers[name]()
    if (Buffer.isBuffer(answer))
      response.setHeader('X-WPMC-Bytes', 'gzip').end(answer)
    else
      response
        .writeHead('code' in answer ? 500 : 200)
        .end(JSON.stringify(answer))
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => server.close())
  const { port } = server.address() as AddressInfo
  const fake = { ...site, url: `http://127.0.0.1:${port}` }

  const file = join(dir, 'short')
  await writeBackup(fake, file, 3, progress)
  const manifest = await verifyArchive(file, signal, () => {})
  assert.deepEqual(manifest.skipped, ['x.log'])

  const openFiles = () =>
    readdirSync('/proc/self/fd').filter((fd) => {
      try {
        return readlinkSync(`/proc/self/fd/${fd}`).startsWith(dir)
      } catch {
        return false
      }
    })
  if (process.platform !== 'linux') return
  // With a code, so it is not tried again.
  answers.files = () => ({ code: 'broken', message: 'No files' })
  await assert.rejects(writeBackup(fake, file, 3, progress), /No files/)
  assert.deepEqual(openFiles(), [], 'the archive is closed after a failure')
  symlinkSync('/dev/full', join(dir, 'full.sql'))
  await assert.rejects(writeBackup(fake, join(dir, 'full'), 3, progress), {
    code: 'ENOSPC',
  })
})
