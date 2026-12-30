import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import type { ChatView } from '../shared/types.ts'

// Runs the real Claude Code, with an empty configuration and a fake model.
const configDir = mkdtempSync(join(tmpdir(), 'wp-manage-test-'))
for (const name of Object.keys(process.env))
  if (/^(ANTHROPIC|CLAUDE)/.test(name)) delete process.env[name]
process.env.CLAUDE_CONFIG_DIR = configDir
process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1'
process.env.ANTHROPIC_API_KEY = 'test'
process.env.DATABASE_PATH = ':memory:'

const { app } = await import('./app.ts')
const { getSearchReport } = await import('./search-console.ts')
const { getSecurity, getSeo, saveSeo } = await import('./connector.ts')
const { siteInput } = await import('./site-input.ts')

const readJson = async (request: IncomingMessage) => {
  let text = ''
  for await (const chunk of request) text += chunk
  return text ? JSON.parse(text) : null
}
const listen = async (server: Server) => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const toolCalls: string[] = []
let searchError: string | null = null
let savedSeo: unknown
type Answer = { data: unknown; status?: number }

const day = (date: string, clicks: number, position: number) => ({
  keys: [date],
  clicks,
  impressions: clicks * 10,
  ctr: 0.1,
  position,
})

/** The REST routes of the fake site, by path. */
const routes: Record<string, (message: unknown, url: URL) => Answer> = {
  '/wp-manage/v1/status': () => ({
    data: { core: { version: '7.2' }, php: '8.3', plugins: [] },
  }),
  '/wp-manage/v1/update-core': () => {
    toolCalls.push('update-core')
    return { data: { version: '7.3' } }
  },
  '/wp-manage/v1/upgrade-database': () => {
    toolCalls.push('upgrade-database')
    return { data: {} }
  },
  '/wp-manage/v1/seo': () => ({
    data: { code: 'wpmc_no_rank_math', message: 'no' },
    status: 409,
  }),
  '/wp-manage/v1/security': () => ({
    data: {
      inactive: [
        { id: 'login-honeypot' },
        { id: 'disable-application-password' },
      ],
    },
  }),
  '/wp-manage/v1/search-console': (_, { searchParams }) => {
    if (searchError)
      return { data: { code: searchError, message: 'no' }, status: 409 }
    if (searchParams.get('dimensions') !== 'date') return { data: { rows: [] } }
    return {
      data: {
        rows: [
          day('2026-01-29', 5, 9),
          day('2026-01-30', 10, 4),
          day('2026-02-26', 30, 2),
        ],
      },
    }
  },
  '/rankmath/v1/updateMeta': (message) => {
    savedSeo = message
    return { data: { slug: true } }
  },
}

/** A site that has WordPress, but not the connector. */
function answerPlainSite(path: string, authorization?: string): Answer {
  if (path !== '/wp/v2/users/me')
    return { data: { code: 'rest_no_route', message: 'No route' }, status: 404 }
  const valid = `Basic ${Buffer.from('admin:secret').toString('base64')}`
  return authorization === valid
    ? { data: { id: 1 } }
    : { data: { code: 'rest_not_logged_in' }, status: 401 }
}

type McpMessage = {
  id?: number
  method: string
  params: { name: string; protocolVersion: string }
}

const mcpMethods: Record<string, (params: McpMessage['params']) => unknown> = {
  initialize: ({ protocolVersion }) => ({
    protocolVersion,
    capabilities: { tools: {} },
    serverInfo: { name: 'fake', version: '1' },
  }),
  'tools/list': () => ({
    tools: [
      {
        name: 'list-pages',
        inputSchema: { type: 'object' },
        annotations: { readOnlyHint: true },
      },
      { name: 'delete-page', inputSchema: { type: 'object' } },
    ],
  }),
  'tools/call': ({ name }) => {
    toolCalls.push(name)
    return { content: [{ type: 'text', text: 'done' }] }
  },
}

function answerMcp({ id, method, params }: McpMessage): Answer {
  const result = mcpMethods[method]?.(params)
  return {
    data: result
      ? { jsonrpc: '2.0', id, result }
      : { jsonrpc: '2.0', id, error: { code: -32601, message: 'no' } },
  }
}

const wordpress = createServer(async (request, response) => {
  const message = await readJson(request)
  const url = new URL(request.url ?? '/', 'http://localhost')
  const [site, path] = url.pathname.split('/wp-json')

  let answer: Answer
  if (site === '/plain')
    answer = answerPlainSite(path, request.headers.authorization)
  else if (routes[path]) answer = routes[path](message, url)
  else if (request.method !== 'POST') answer = { data: {}, status: 405 }
  else if (message.id === undefined) return response.writeHead(202).end()
  else answer = answerMcp(message)

  response.writeHead(answer.status ?? 200, {
    'Content-Type': 'application/json',
  })
  response.end(JSON.stringify(answer.data))
})

let callCount = 0
/** Replies of the fake model, in order: a tool name, or text. */
let script: ({ tool: string } | { text: string })[] = []
let requests: {
  model: string
  tools?: { name: string }[]
  messages: unknown[]
}[] = []
const model = createServer(async (request, response) => {
  const body = await readJson(request)
  if (!request.url?.startsWith('/v1/messages?') || !body?.tools?.length)
    return response.writeHead(404).end()
  requests.push(body)
  const next = script.shift() ?? { text: 'unexpected request' }
  const isTool = 'tool' in next
  const events = [
    {
      type: 'message_start',
      message: {
        id: 'msg',
        type: 'message',
        role: 'assistant',
        model: 'fake',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    },
    {
      type: 'content_block_start',
      index: 0,
      content_block: isTool
        ? {
            type: 'tool_use',
            id: `call_${++callCount}`,
            name: `mcp__site__${next.tool}`,
            input: {},
          }
        : { type: 'text', text: '' },
    },
    ...(isTool
      ? []
      : [
          {
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'text_delta', text: next.text },
          },
        ]),
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: {
        stop_reason: isTool ? 'tool_use' : 'end_turn',
        stop_sequence: null,
      },
      usage: { output_tokens: 1 },
    },
    { type: 'message_stop' },
  ]
  response.writeHead(200, { 'Content-Type': 'text/event-stream' })
  for (const event of events)
    response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
  response.end()
})

const call = (path: string, body?: unknown, headers = {}) =>
  app.request(`http://localhost${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      host: 'localhost',
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  })

let siteId: number
before(async () => {
  process.env.ANTHROPIC_BASE_URL = await listen(model)
  const response = await call('/api/sites', {
    url: await listen(wordpress),
    username: 'admin',
    appPassword: 'secret',
  })
  assert.equal(response.status, 201)
  const site = (await response.json()) as { id: number; appPassword?: string }
  assert.equal(site.appPassword, undefined)
  siteId = site.id
})
after(() => {
  wordpress.close()
  model.close()
  rmSync(configDir, { recursive: true, force: true })
})

async function startChat() {
  toolCalls.length = 0
  requests = []
  const created = await call(`/api/sites/${siteId}/chats`, { text: 'halo' })
  const { id } = (await created.json()) as { id: number }
  const path = `/api/sites/${siteId}/chats/${id}`
  const view = async () => (await (await call(path)).json()) as ChatView
  return {
    view,
    run: async (text: string) => (await call(`${path}/run`, { text })).text(),
  }
}

test('tool calls run without asking, and are saved with the reply', async () => {
  script = [{ tool: 'list-pages' }, { tool: 'delete-page' }, { text: 'Beres.' }]
  const chat = await startChat()
  assert.match(await chat.run('hapus halaman'), /Beres\./)
  assert.deepEqual(toolCalls, ['list-pages', 'delete-page'])

  const { running, messages } = await chat.view()
  assert.equal(running, false)
  assert.deepEqual(
    messages.flatMap(({ parts }) =>
      parts.map((part) =>
        part.type === 'text' ? part.text : [part.name, part.result?.text],
      ),
    ),
    [
      'hapus halaman',
      ['list-pages', 'done'],
      ['delete-page', 'done'],
      'Beres.',
    ],
  )
})

test('a prompt can update WordPress', async () => {
  script = [{ tool: 'wp-manage-update-wordpress' }, { text: 'Beres.' }]
  const chat = await startChat()
  await chat.run('update wordpress')
  assert.deepEqual(toolCalls, ['update-core', 'upgrade-database'])
})

test('search data is split into two periods, or says what is missing', async () => {
  const site = {
    url: `http://127.0.0.1:${(wordpress.address() as AddressInfo).port}`,
    username: 'admin',
    appPassword: 'secret',
  }
  const now = Date.parse('2026-03-01T12:00:00Z')
  const result = await getSearchReport(site, now)
  assert.ok('report' in result)
  const { report } = result
  assert.deepEqual(
    [report.startDate, report.endDate, report.days.length],
    ['2026-01-30', '2026-02-26', 28],
  )
  assert.deepEqual(report.current, {
    clicks: 40,
    impressions: 400,
    ctr: 0.1,
    position: 2.5,
  })
  assert.equal(report.previous.clicks, 5)

  searchError = 'wpmc_no_site_kit'
  assert.deepEqual(await getSearchReport(site), { missing: 'site-kit' })
  searchError = null
  const plain = { ...site, url: `${site.url}/plain` }
  assert.deepEqual(await getSearchReport(plain), { missing: 'connector' })
})

test('plugin reports say what is missing, and warn about lockouts', async () => {
  const url = `http://127.0.0.1:${(wordpress.address() as AddressInfo).port}`
  const site = { url, username: 'admin', appPassword: 'secret' }
  assert.deepEqual(await getSeo(site), { missing: 'plugin' })
  assert.deepEqual(await getSecurity({ ...site, url: `${url}/plain` }), {
    missing: 'connector',
  })
  const security = await getSecurity(site)
  assert.ok('report' in security)
  assert.deepEqual(
    security.report.inactive.map((item) => item.blocksThisApp),
    [false, true],
  )
})

test('saving SEO fields leaves the others alone', async () => {
  const url = `http://127.0.0.1:${(wordpress.address() as AddressInfo).port}`
  const site = { url, username: 'admin', appPassword: 'secret' }
  await saveSeo(site, 7, { description: 'Baru', title: '' })
  assert.deepEqual(savedSeo, {
    objectType: 'post',
    objectID: 7,
    meta: { rank_math_description: 'Baru', rank_math_title: '' },
  })
})

test('a chat remembers its earlier messages', async () => {
  script = [{ text: 'Oke.' }, { text: 'Ya.' }]
  const chat = await startChat()
  await chat.run('namaku Budi')
  await chat.run('masih ingat?')
  assert.match(JSON.stringify(requests.at(-1)?.messages), /namaku Budi/)
})

test('a site without the connector connects, but has no updates', async () => {
  const site = {
    url: `http://127.0.0.1:${(wordpress.address() as AddressInfo).port}/plain`,
    username: 'admin',
  }
  const wrong = await call('/api/sites', { ...site, appPassword: 'wrong' })
  assert.equal(wrong.status, 502)
  assert.match(await wrong.text(), /menolak login/)

  const created = await call('/api/sites', { ...site, appPassword: 'secret' })
  assert.equal(created.status, 201)
  const { id } = (await created.json()) as { id: number }
  const status = await call(`/api/sites/${id}/status`)
  assert.equal(await status.json(), null)
  const update = await call(`/api/sites/${id}/update-core`, {})
  assert.match(await update.text(), /butuh plugin WP Manage Connector/)
})

test('the chosen model is used, and unknown models are refused', async () => {
  const put = (model: string | null) =>
    app.request('http://localhost/api/claude', {
      method: 'PUT',
      headers: { host: 'localhost', 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
    })
  assert.equal((await put('no-such-model')).status, 400)
  assert.equal((await put('haiku')).status, 200)
  script = [{ text: 'Hai.' }, { text: 'Hai.' }]
  const chat = await startChat()
  await chat.run('halo')
  assert.match(requests[0].model, /haiku/)

  assert.equal((await put(null)).status, 200)
  await chat.run('halo lagi')
  assert.doesNotMatch(requests[1].model, /haiku/)
})

test('Claude gets the tools of the site and nothing else', async () => {
  script = [{ text: 'Hai.' }]
  const chat = await startChat()
  await chat.run('halo')
  const names = requests[0].tools?.map(({ name }) => name)
  assert.deepEqual(
    // Claude Code adds this inert entry itself.
    names?.filter((name) => name !== 'DeferredToolPlaceholder').sort(),
    [
      'mcp__site__delete-page',
      'mcp__site__list-pages',
      'mcp__site__wp-manage-check-updates',
      'mcp__site__wp-manage-save-seo',
      'mcp__site__wp-manage-search-console',
      'mcp__site__wp-manage-security-status',
      'mcp__site__wp-manage-unlock-ip',
      'mcp__site__wp-manage-update-plugin',
      'mcp__site__wp-manage-update-wordpress',
    ],
  )
})

test('requests from other websites are refused', async () => {
  const other = { origin: 'https://evil.example' }
  assert.equal((await call('/api/sites', undefined, other)).status, 403)
  const rebound = { host: 'evil.example' }
  assert.equal((await call('/api/sites', undefined, rebound)).status, 403)
})

test('site addresses are normalised and restricted', () => {
  const parse = (extra: object) =>
    siteInput.safeParse({ url: 'example.com/blog/', username: 'a', ...extra })
  assert.equal(parse({}).data?.url, 'https://example.com/blog')
  assert.equal(
    parse({}).data?.mcpUrl,
    'https://example.com/blog/wp-json/mcp/mcp-adapter-default-server',
  )
  assert.equal(parse({ url: 'http://example.com' }).success, false)
  assert.equal(parse({ url: 'http://situs.test' }).success, true)
  assert.equal(
    parse({ extraMcpUrl: 'https://evil.example/mcp' }).success,
    false,
  )
})
