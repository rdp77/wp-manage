import assert from 'node:assert/strict'
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const dir = mkdtempSync(join(tmpdir(), 'wp-manage-test-'))
process.env.DATABASE_PATH = ':memory:'
process.env.WP_MANAGE_KEY_FILE = join(dir, 'key')
process.env.WP_MANAGE_SITE_BACKUP_DIR = join(dir, 'sites')

const { createArchive, verifyArchive } = await import(
  './site-backup/archive.ts'
)
const { missingPrograms } = await import('./site-backup/programs.ts')
const { backUpWhenDue } = await import('./site-backup/schedule.ts')
const { getBackupJob, startBackup, startRestore } = await import(
  './site-backup/job.ts'
)
const { readBackupSettings, saveBackupSettings, viewBackupSettings } =
  await import('./site-backup/settings.ts')
const { listBackups, localFolder, removeBackup, removeOldBackups } =
  await import('./site-backup/store.ts')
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
const settings = {
  level: 3 as const,
  destination: 'local' as const,
  schedule: 'off' as const,
  keep: 2,
  s3: null,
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
