import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, mock, test } from 'node:test'

const dir = mkdtempSync(join(tmpdir(), 'wp-manage-test-'))
process.env.DATABASE_PATH = join(dir, 'test.db')
process.env.WP_MANAGE_KEY_FILE = join(dir, 'config', 'key')

const { listActivities } = await import('./activity.ts')
const { runChecked } = await import('./checked-change.ts')
const { db } = await import('./db.ts')
const { checkUptime } = await import('./monitor.ts')
const { sites } = await import('./schema.ts')
const { lockSites } = await import('./site-lock.ts')
const { decrypt, encrypt } = await import('./secrets.ts')

let siteCode = 200
let online = true
mock.method(globalThis, 'fetch', async (input: string | URL) => {
  const url = new URL(input)
  if (url.host === 'www.gstatic.com') {
    if (!online) throw new TypeError('fetch failed')
    return new Response(null, { status: 204 })
  }
  if (!siteCode) throw new TypeError('fetch failed')
  return new Response('', { status: siteCode })
})

const site = db
  .insert(sites)
  .values({
    name: 'Example',
    url: 'https://example.test',
    username: 'admin',
    appPassword: 'very secret',
    mcpUrl: 'https://example.test/mcp',
  })
  .returning()
  .get()

after(() => rmSync(dir, { recursive: true, force: true }))

test('passwords are encrypted in the database and readable in the app', () => {
  assert.equal(site.appPassword, 'very secret')
  const raw = db.$client.prepare('SELECT app_password FROM sites').pluck().get()
  assert.match(String(raw), /^v1:/)
  assert.notEqual(encrypt('a'), encrypt('a'))
  assert.equal(decrypt(encrypt('é')), 'é')
  assert.equal(decrypt(`v1:${Buffer.alloc(40).toString('base64')}`), '')
})

const outages = () =>
  listActivities(site, 10).map(({ action, detail }) => [action, detail])

test('an outage is recorded once, and so is its end', async () => {
  assert.equal(await checkUptime(site, 0), true)
  assert.deepEqual(outages(), [])
  siteCode = 500
  assert.equal(await checkUptime(site, 0), false)
  await checkUptime(site, 0)
  const down = ['Site down', 'Site answers HTTP 500']
  assert.deepEqual(outages(), [down])
  siteCode = 200
  await checkUptime(site, 0)
  assert.deepEqual(outages(), [['Site back up', null], down])
})

test('a site that is being updated is not down, and one being copied can be', async () => {
  const before = outages()
  siteCode = 503
  const release = lockSites([site.id], 'An update')
  assert.equal(await checkUptime(site, 0), null)
  release()
  assert.deepEqual(outages(), before)
  const end = lockSites([site.id], 'A backup', 'backup')
  assert.equal(await checkUptime(site, 0), false)
  end()
  siteCode = 200
  await checkUptime(site, 0)
})

test('nothing is recorded while this computer is offline', async () => {
  const before = outages()
  siteCode = 0
  online = false
  assert.equal(await checkUptime(site, 0), null)
  assert.deepEqual(outages(), before)
})

test('an update is not undone because this computer is offline', async () => {
  let undone = 0
  const update = (run: () => void) => {
    siteCode = 200
    online = true
    return runChecked(
      {
        name: 'Update',
        run: async () => run(),
        prepare: async () => ({
          run: async () => {
            undone++
            siteCode = 200
          },
          result: 'The old version is back',
        }),
      },
      [site.url],
      5,
    )
  }
  await update(() => {
    siteCode = 0
    online = false
    setTimeout(() => {
      siteCode = 200
      online = true
    }, 50)
  })
  assert.equal(undone, 0)
  const broken = update(() => {
    siteCode = 0
  })
  await assert.rejects(broken, /broke the site.*The old version is back/)
  assert.equal(undone, 1)
})
