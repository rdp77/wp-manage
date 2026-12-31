import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, mock, test } from 'node:test'
import type { KumaView } from '../shared/types.ts'

const dir = mkdtempSync(join(tmpdir(), 'wp-manage-test-'))
process.env.DATABASE_PATH = ':memory:'
process.env.WP_MANAGE_KEY_FILE = join(dir, 'key')
after(() => rmSync(dir, { recursive: true, force: true }))

const { app } = await import('./app.ts')
const { db } = await import('./db.ts')
const { sites } = await import('./schema.ts')
const { groupBySite, parseMetrics, pushHeartbeat } = await import(
  './uptime-kuma.ts'
)

const addSite = (url: string) =>
  db
    .insert(sites)
    .values({ name: url, url, username: 'a', appPassword: 'b', mcpUrl: url })
    .returning()
    .get()
const main = addSite('https://example.com')
const blog = addSite('https://example.com/blog')

const labels = (id: string, name: string, url: string, hostname = 'null') =>
  `monitor_id="${id}",monitor_name="${name}",monitor_type="http",monitor_url="${url}",monitor_hostname="${hostname}",monitor_port="null"`
const first = labels(
  '1',
  'My \\"main\\" {site}, a=1',
  'https://www.example.com/',
)
const METRICS = `# HELP monitor_status Monitor Status
monitor_uptime_ratio{${first},window="1d"} 0.5
monitor_uptime_ratio{${first},window="30d"} 0.999
monitor_uptime_ratio{${first},window="365d"} 1
monitor_response_time{${first}} 53
monitor_status{${first}} 1
monitor_response_time{${labels('2', 'Blog', 'https://example.com/blog/a')}} -1
monitor_status{${labels('2', 'Blog', 'https://example.com/blog/a')}} 0
monitor_status{${labels('3', 'Port', 'https://', 'example.com')}} 3
monitor_status{${labels('4', 'Other', 'https://example.com.evil.test/')}} 1
monitor_status{${labels('5', 'Blogger', 'https://example.com/blogger')}} 1
`

test('monitors are read, and belong to the site they watch', () => {
  const groups = groupBySite([main, blog], parseMetrics(METRICS))
  assert.deepEqual(groups[main.id]?.[0], {
    id: '1',
    name: 'My "main" {site}, a=1',
    status: 'up',
    responseMs: 53,
    uptimeDay: 0.5,
    uptimeMonth: 0.999,
  })
  const names = (id: number) => groups[id]?.map(({ name }) => name)
  assert.deepEqual(names(main.id)?.slice(1), ['Port', 'Blogger'])
  assert.deepEqual(names(blog.id), ['Blog'])
  assert.deepEqual(
    [groups[blog.id][0].status, groups[blog.id][0].responseMs],
    ['down', null],
  )
})

test('monitors of versions without an id stay apart', () => {
  const old = METRICS.replace(/monitor_id="\d",/g, '')
  assert.equal(groupBySite([main, blog], parseMetrics(old))[main.id].length, 3)
})

const asked: { url: string; authorization?: string }[] = []
let pushWorks = true
mock.method(
  globalThis,
  'fetch',
  async (url: string, init: { headers: Record<string, string> }) => {
    asked.push({ url, authorization: init.headers.Authorization })
    if (url.includes('/api/push/'))
      return Response.json({ ok: pushWorks, msg: 'Not active' })
    const isKnown =
      init.headers.Authorization ===
      `Basic ${Buffer.from(':uk1_key').toString('base64')}`
    return new Response(isKnown ? METRICS : '', { status: isKnown ? 200 : 401 })
  },
)

const save = async (input: object) => {
  const response = await app.request('http://localhost/api/uptime-kuma', {
    method: 'PUT',
    headers: { host: 'localhost', 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey: '', push: false, pushToken: '', ...input }),
  })
  const text = await response.text()
  return { status: response.status, text, view: JSON.parse(text) as KumaView }
}

test('the secrets stay in the server, and go to no other address', async () => {
  const url = 'https://kuma.test'
  assert.equal((await save({ url, apiKey: 'wrong' })).status, 400)
  const saved = await save({
    url: `${url}/dashboard`,
    apiKey: 'uk1_key',
    push: true,
    pushToken: `${url}/api/push/secretToken?status=up&msg=OK&ping=`,
  })
  assert.equal(saved.status, 200)
  assert.equal(saved.view.url, url)
  assert.doesNotMatch(saved.text, /uk1_key|secretToken/)
  assert.equal(saved.view.sites[blog.id][0].name, 'Blog')
  assert.equal((await save({ url, push: true })).status, 200)

  asked.length = 0
  assert.equal((await save({ url: 'https://other.test' })).status, 400)
  assert.equal(
    (await save({ url: 'https://other.test', push: true })).status,
    400,
  )
  const sent = Buffer.from(
    asked[0].authorization?.split(' ')[1] ?? '',
    'base64',
  ).toString()
  assert.deepEqual([asked.length, sent], [1, ':'])
})

test('this app reports that it runs, until it is disconnected', async () => {
  asked.length = 0
  await pushHeartbeat()
  assert.equal(
    asked[0].url,
    'https://kuma.test/api/push/secretToken?status=up&msg=OK',
  )
  pushWorks = false
  await pushHeartbeat()
  const view = async () =>
    (await (
      await app.request('http://localhost/api/uptime-kuma', {
        headers: { host: 'localhost' },
      })
    ).json()) as KumaView
  assert.match(String((await view()).pushError), /Not active/)

  assert.equal((await save({ url: '' })).view.url, null)
  asked.length = 0
  await pushHeartbeat()
  await view()
  assert.deepEqual(asked, [])
})
