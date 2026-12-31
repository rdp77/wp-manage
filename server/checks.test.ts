import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import type { LinkReport, SpeedReport } from '../shared/types.ts'

process.env.DATABASE_PATH = ':memory:'

const { db } = await import('./db.ts')
const { sites } = await import('./schema.ts')
const { findLinks, linkCheck } = await import('./link-check.ts')
const { speedCheck } = await import('./speed-check.ts')
const { isAffected } = await import('./vulnerabilities.ts')
const { compareVersions, isOlder } = await import('./versions.ts')
const { beat, readClosed } = await import('./heartbeat.ts')

const site = db
  .insert(sites)
  .values({
    name: 'Example',
    // Addresses instead of names, so nothing is looked up.
    url: 'https://203.0.113.1',
    username: 'admin',
    appPassword: 'secret',
    mcpUrl: 'https://203.0.113.1/mcp',
  })
  .returning()
  .get()

const html = (body: string) =>
  new Response(body, { headers: { 'content-type': 'text/html' } })
const moved = (location: string) =>
  new Response(null, { status: 301, headers: { location } })

const asked: string[] = []
let answers: Record<string, () => Response> = {}
let online = true
mock.method(
  globalThis,
  'fetch',
  async (input: string | URL, { method = 'GET' } = {}) => {
    const url = new URL(input)
    for (const name of ['wp-manage-check', '_']) url.searchParams.delete(name)
    asked.push(`${method} ${url.href}`)
    if (!online) throw new TypeError('fetch failed')
    const answer = answers[url.href]?.() ?? new Response('', { status: 404 })
    Object.defineProperty(answer, 'url', { value: url.href })
    return answer
  },
)
const own = 'https://203.0.113.1'
const other = 'https://203.0.113.2'
const list = (type: string, links: string[]) => ({
  [`${own}/wp-json/wp/v2/${type}?per_page=100&page=1&_fields=link`]: () =>
    Response.json(links.map((link) => ({ link }))),
})

test('links are read from a page, and scripts and comments are not', () => {
  const page = `
    <a class="x" href="/a?b=1&#038;c=2#part">A</a> <a href='b.html'>B</a>
    <a title="1 > 0" href=/c>C</a> <img data-src="/lazy.png" src="/d.png">
    <!-- <a href="/hidden">x</a> --><script>'<a href="/code">'</script>
    <a href="mailto:a@b.test">M</a> <a href="#top">Top</a> <a>None</a>
    <a href="/wp-admin/post.php">Edit</a> <a href="http://[bad">Bad</a>`
  assert.deepEqual(findLinks(page, 'https://a.test/dir/page'), [
    'https://a.test/a?b=1&c=2',
    'https://a.test/dir/b.html',
    'https://a.test/c',
    'https://a.test/d.png',
    'https://a.test/dir/page',
  ])
})

test('broken links are named with their pages, and doubtful ones are not', async () => {
  answers = {
    ...list('pages', [`${own}/about`]),
    ...list('posts', [`${own}/failing`]),
    [`${own}/`]: () =>
      html(`<a href="/about">1</a> <a href="/gone">2</a>
        <a href="${other}/refuses">3</a> <a href="${other}/moved">4</a>
        <a href="http://127.0.0.1:8787/api/sites">5</a>
        <a href="${other}/to-local">6</a> <img src="/failing.png">`),
    [`${own}/about`]: () => html('<a href="/gone">1</a>'),
    [`${own}/failing`]: () => new Response('', { status: 500 }),
    [`${own}/failing.png`]: () => new Response('', { status: 503 }),
    [`${other}/refuses`]: () => new Response('', { status: 403 }),
    [`${other}/moved`]: () => moved('/gone-too'),
    [`${other}/to-local`]: () => moved('http://192.168.1.1/admin'),
  }
  await linkCheck.run(site)
  const { report } = linkCheck.status(site) as { report: LinkReport }
  const found = report.broken.map(({ url, problem, pages }) => [
    url,
    problem,
    pages.length,
  ])
  assert.deepEqual(
    new Set(found.map((row) => row.join(' '))),
    new Set([
      `${own}/failing Answers HTTP 500 0`,
      `${own}/gone Page not found (404) 2`,
      `${own}/failing.png Answers HTTP 503 1`,
      `${other}/moved Page not found (404) 1`,
    ]),
  )
  assert.equal(report.pages, 3)
  assert.ok(!asked.some((line) => /127\.0\.0\.1|192\.168/.test(line)))
  assert.equal(linkCheck.isDue(site), false)
})

test('a site that is offline keeps its last link report', async () => {
  answers = { ...list('pages', []), ...list('posts', []) }
  await assert.rejects(linkCheck.run(site), /could be read/)
  assert.equal(linkCheck.status(site).report?.pages, 3)
  assert.match(String(linkCheck.status(site).check?.error), /could be read/)
})

test('a link check that cannot list all posts fails', async () => {
  const full = Array.from({ length: 100 }, (_, id) => `${own}/${id}`)
  answers = { ...list('pages', full), ...list('posts', []) }
  const next = `${own}/wp-json/wp/v2/pages?per_page=100&page=2&_fields=link`
  answers[next] = () => Response.json({ message: 'Busy' }, { status: 503 })
  await assert.rejects(linkCheck.run(site), /Busy/)
  answers[next] = () =>
    Response.json(
      { code: 'rest_post_invalid_page_number', message: 'No such page' },
      { status: 400 },
    )
  answers[`${own}/`] = () => html('Home')
  await linkCheck.run(site)
  assert.equal(linkCheck.status(site).report?.pages, 101)
})

test('links are not called broken when this computer goes offline', async () => {
  answers = {
    ...list('pages', []),
    ...list('posts', []),
    [`${own}/`]: () => {
      online = false
      return html('<a href="/a">1</a> <a href="/b">2</a>')
    },
  }
  await assert.rejects(linkCheck.run(site), /went offline/)
  online = true
  assert.equal(linkCheck.status(site).report?.pages, 101)
})

test('the speed of a page is stored, or what the site lacks for it', async () => {
  const route = `${own}/wp-json/wp-manage/v1/page-speed?url=${encodeURIComponent(own)}`
  answers = { [`${own}/`]: () => html('Home') }
  const answer = (data: object, status = 200) => {
    answers[route] = () => Response.json(data, { status })
  }
  answer({ code: 'wpmc_no_site_kit', message: 'no' }, 409)
  await speedCheck.run(site)
  assert.equal(speedCheck.status(site).check?.missing, 'site-kit')
  answer({ message: 'Google is busy' }, 500)
  await assert.rejects(speedCheck.run(site), /Google is busy/)
  const speed = { score: 90, advice: [] }
  answer(speed)
  await speedCheck.run(site)
  const expected = { pages: [{ url: own, speed }] } as unknown as SpeedReport
  assert.deepEqual(speedCheck.status(site).report, expected)
})

test('versions are compared by their numbers', () => {
  assert.ok(compareVersions('1.10', '1.9.9') > 0)
  assert.equal(compareVersions('5.3', '5.3.0'), 0)
  assert.ok(isOlder('2.0-beta1', '2.0'))
  assert.ok(!isOlder('1.0', '1.0.0'))
  const range = {
    min_version: '2.0',
    min_operator: 'ge',
    max_version: '2.4',
    max_operator: 'le',
  }
  assert.deepEqual(
    ['1.9', '2.0', '2.4', '2.4.1'].map((version) => isAffected(version, range)),
    [false, true, true, false],
  )
  assert.equal(isAffected('1', null), true)
})

test('the dashboard tells for a day that the app was closed', () => {
  const start = Date.parse('2026-01-01T00:00:00Z')
  const hour = 60 * 60 * 1000
  beat(start)
  beat(start + 60_000)
  assert.equal(readClosed(start + 60_000), null)
  beat(start + 9 * hour)
  assert.deepEqual(readClosed(start + 10 * hour), {
    from: '2026-01-01T00:01:00.000Z',
    to: '2026-01-01T09:00:00.000Z',
  })
  assert.equal(readClosed(start + 40 * hour), null)
})
