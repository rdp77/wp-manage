import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { eq, getTableName, is } from 'drizzle-orm'
import { SQLiteTable } from 'drizzle-orm/sqlite-core'
import { unzipSync } from 'fflate'
import type {
  Activity,
  BackupStatus,
  ChatView,
  CheckResult,
  DatabaseJob,
  GithubView,
  IndexReport,
  MergeOverview,
  Overview,
  PagePreview,
  RestoreResult,
  RunEvent,
  SiteStatus,
  SiteView,
  Stored,
  UpdateJob,
  VulnerabilityReport,
} from '../shared/types.ts'

// Runs the real Claude Code, with an empty configuration and a fake model.
const configDir = mkdtempSync(join(tmpdir(), 'wp-manage-test-'))
for (const name of Object.keys(process.env))
  if (/^(ANTHROPIC|CLAUDE)/.test(name)) delete process.env[name]
process.env.CLAUDE_CONFIG_DIR = configDir
process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1'
process.env.ANTHROPIC_API_KEY = 'test'
process.env.DATABASE_PATH = ':memory:'
process.env.WP_MANAGE_BACKUP_DIR = join(configDir, 'backups')
process.env.WP_MANAGE_KEY_FILE = join(configDir, 'key')
process.env.WP_MANAGE_SITE_BACKUP_DIR = join(configDir, 'sites')

const { app } = await import('./app.ts')
const { getSearchReport } = await import('./search-console.ts')
const { getSecurity, getSeo, saveSeo } = await import('./connector.ts')
const { addShortsmithJob, getShortsmith, getTurnau } = await import(
  './content-plugins.ts'
)
const { updateFromGithub } = await import('./auto-update.ts')
const { connectorVersion } = await import('./connector-zip.ts')
const { db } = await import('./db.ts')
const { indexCheck } = await import('./index-status.ts')
const { closeInterruptedJobs, getUpdateJobs, startUpdates } = await import(
  './update-job.ts'
)
const { TABLES } = await import('./backup.ts')
const { saveBackupSettings } = await import('./site-backup/settings.ts')
const { saveReport } = await import('./reports.ts')
const { readSetting, writeSetting } = await import('./settings.ts')
const { setPluginActive } = await import('./updates.ts')
const { lockSites } = await import('./site-lock.ts')
const { endInterruptedSessions, sessionKey, storeSession } = await import(
  './site-backup/session.ts'
)
const schema = await import('./schema.ts')
const { indexHistory, sites } = schema
const { siteInput } = await import('./site-input.ts')

const realFetch = globalThis.fetch
/** Known security problems of the plugins, by slug. The real source is another website. */
let problems: Record<string, unknown[]> = {}
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (url.host === 'api.github.com')
    return answerGithub(url.pathname, new Headers(init?.headers))
  if (url.host !== 'www.wpvulnerability.net') return realFetch(input, init)
  const vulnerability = problems[url.pathname.split('/')[2]] ?? null
  return Response.json({ error: 0, data: { vulnerability } })
}

const githubVersion = '0.4.2'
let githubDigest: string | undefined
let githubToken = 'Bearer good'
function answerGithub(path: string, headers: Headers) {
  const authorization = headers.get('authorization')
  const isPublic = path.startsWith('/repos/rdp77/shortsmith')
  if (authorization === null ? !isPublic : authorization !== githubToken)
    return Response.json({}, { status: authorization ? 401 : 404 })
  if (path.endsWith('/assets/1')) return new Response('zip')
  const [, , , name] = path.split('/')
  return Response.json({
    tag_name: githubVersion,
    assets: [
      {
        name: `${name}.zip`,
        url: `https://api.github.com/repos/rdp77/${name}/releases/assets/1`,
        digest: githubDigest,
      },
    ],
  })
}

const readText = async (request: IncomingMessage) => {
  let text = ''
  for await (const chunk of request) text += chunk
  return text
}
const readJson = async (request: IncomingMessage) =>
  JSON.parse((await readText(request)) || 'null')
const listen = async (server: Server) => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const toolCalls: string[] = []
let searchError: string | null = null
let savedSeo: unknown
let installed: unknown[] = []
let newCore: string | null = null
let themes: unknown[] = []
let activations: boolean[] = []
let indexFails = false
let sentConnector: unknown
let sentPackages: object[] = []
let wordpressUrl = ''
let previewUrl = ''
let editorActive = false
let updated: string[] = []
let homeStatus = 200
let canRestore = false
let editorStuck = false
let coreBreaks = false
let agentError: string | undefined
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
    data: {
      core: { version: '7.2', newVersion: newCore },
      php: '8.3',
      plugins: installed,
      themes,
    },
  }),
  '/wp-manage/v1/update-plugin': (message) => {
    const { plugin } = message as { plugin: string }
    updated.push(plugin)
    if (plugin === 'breaker') homeStatus = 500
    return plugin === 'failing'
      ? { data: { message: 'Not possible' }, status: 500 }
      : { data: {} }
  },
  '/wp-manage/v1/update-theme': (message) => {
    updated.push((message as { theme: string }).theme)
    return { data: {} }
  },
  '/wp-manage/v1/plugin-active': (message) => {
    const { active } = message as { active: boolean }
    activations.push(active)
    homeStatus = active ? 500 : 200
    return { data: { active } }
  },
  '/wp-manage/v1/prepare-rollback': () =>
    canRestore
      ? { data: { key: 'recovery-key' } }
      : { data: { code: 'rest_no_route', message: 'No' }, status: 404 },
  '/wp-manage/v1/prepare-activation': () =>
    routes['/wp-manage/v1/prepare-rollback'](null, new URL('http://a.test')),
  '/wp-manage/v1/update-connector': (message) => {
    sentConnector = message
    return { data: { version: '1' } }
  },
  '/wp-manage/v1/install-package': (message) => {
    sentPackages.push(message as object)
    return { data: { version: githubVersion } }
  },
  '/wp-manage/v1/keep-core': () =>
    canRestore
      ? { data: { url: `${wordpressUrl}/agent`, key: 'k', keptBytes: 1 } }
      : routes['/wp-manage/v1/prepare-rollback'](
          null,
          new URL('http://a.test'),
        ),
  '/wp-manage/v1/update-core': () => {
    toolCalls.push('update-core')
    if (coreBreaks) homeStatus = 500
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
  '/wp-manage/v1/index-status': (_, { searchParams }) => {
    const offset = Number(searchParams.get('offset'))
    if (indexFails && offset === 5)
      return { data: { message: 'Quota exceeded' }, status: 500 }
    const pages = [0, 1, 2, 3, 4, 5, 6]
      .slice(offset, offset + Number(searchParams.get('limit')))
      .map((n) => ({ url: `https://a.test/${n}`, indexed: n === 0 }))
    return { data: { total: 7, pages } }
  },
  '/wp-manage/v1/seo-posts': () => ({
    data: {
      posts: [{ id: 7, title: 'Coffee', content: 'About coffee', seo: {} }],
    },
  }),
  '/wp-manage/v1/merge-posts': () => ({
    data: {
      posts: [1, 2, 3, 4].map((id) => ({
        id,
        title: `Post ${id}`,
        start: '',
      })),
      merged: [],
    },
  }),
  '/wp-manage/v1/unlock-ip': () => ({
    data: { code: 'wpmc_not_locked', message: 'Not locked' },
    status: 409,
  }),
  '/wp-manage/v1/turnau': (_, { searchParams }) => ({
    data: Object.fromEntries(
      [...searchParams].filter(([name]) => name !== '_'),
    ),
  }),
  '/wp-manage/v1/turnau/ideas': (message) => ({ data: message as object }),
  '/wp-manage/v1/turnau/bulk': (message) => ({ data: message as object }),
  '/wp-manage/v1/turnau/refresh-text': (_, { searchParams }) => ({
    data: { id: searchParams.get('id') },
  }),
  '/wp-manage/v1/turnau/refresh-publish': (message) => ({
    data: message as object,
  }),
  '/wp-manage/v1/database-cleaner/purge': (message) => {
    const { kind } = message as { kind: string }
    toolCalls.push(`purge ${kind}`)
    if (kind === 'tables_to_repair')
      return { data: { message: 'Locked.' }, status: 500 }
    return { data: { deleted: 3 } }
  },
  '/wp-manage/v1/database-cleaner/action': (message) => {
    toolCalls.push(`action ${(message as { action: string }).action}`)
    return { data: { done: 1, protected: 1 } }
  },
  '/wp-manage/v1/turnau/retry': () => ({ data: { queued: 25 } }),
  '/wp-manage/v1/turnau/calendar': (_, { searchParams }) => ({
    data: { month: searchParams.get('month') },
  }),
  '/wp-manage/v1/shortsmith': () => ({
    data: { code: 'wpmc_no_shortsmith', message: 'no' },
    status: 409,
  }),
  '/wp-manage/v1/shortsmith/jobs': () => ({
    data: { code: 'wpmc_shortsmith_blocked', message: 'No channel' },
    status: 409,
  }),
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
  params: {
    name: string
    protocolVersion: string
    arguments: Record<string, unknown>
  }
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
      ...[
        'elementor-create-preview-link',
        'elementor-list-experiments',
        'elementor-manage-experiments',
      ].map((name) => ({ name, inputSchema: { type: 'object' } })),
    ],
  }),
  'tools/call': ({ name, arguments: args }) => {
    toolCalls.push(name)
    if (name === 'elementor-manage-experiments' && !editorStuck)
      editorActive = args.action === 'enable_atomic_editor'
    const answers: Record<string, unknown> = {
      'elementor-create-preview-link': { url: previewUrl, edit_url: '' },
      'elementor-list-experiments': { atomic_editor: { active: editorActive } },
      'elementor-manage-experiments': {},
    }
    const text = answers[name] ? JSON.stringify(answers[name]) : 'done'
    return { content: [{ type: 'text', text }] }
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
  const url = new URL(request.url ?? '/', 'http://localhost')
  if (url.searchParams.has('wpmc-recover')) {
    assert.equal(await readText(request), 'wpmc_recovery_key=recovery-key')
    homeStatus = 200
    return response.end(JSON.stringify({ version: '1' }))
  }
  if (url.pathname === '/agent') {
    const [, action] =
      (await readText(request)).match(/name="action"\s+(\w+)/) ?? []
    toolCalls.push(`agent ${action}`)
    if (action === 'swap') homeStatus = 200
    return response.end(
      JSON.stringify({ cursor: null, login: true, error: agentError }),
    )
  }
  const message = await readJson(request)
  const [site, path] = url.pathname.split('/wp-json')
  if (url.pathname === '/' && request.method === 'GET')
    return response.writeHead(homeStatus).end('Home')
  if (url.pathname === '/page')
    return response.end('<html><head></head><body>Hello</body></html>')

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
let script: ({ tool: string } | { text: string } | { json: unknown })[] = []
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
  const toolName =
    'tool' in next
      ? `mcp__site__${next.tool}`
      : 'json' in next && 'StructuredOutput'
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
      content_block: toolName
        ? {
            type: 'tool_use',
            id: `call_${++callCount}`,
            name: toolName,
            input: {},
          }
        : { type: 'text', text: '' },
    },
    ...('tool' in next
      ? []
      : [
          {
            type: 'content_block_delta',
            index: 0,
            delta:
              'json' in next
                ? {
                    type: 'input_json_delta',
                    partial_json: JSON.stringify(next.json),
                  }
                : { type: 'text_delta', text: next.text },
          },
        ]),
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: {
        stop_reason: toolName ? 'tool_use' : 'end_turn',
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

const findUpdateJob = () =>
  getUpdateJobs().find(({ items }) =>
    items.some((item) => item.siteId === siteId),
  )
before(async () => {
  process.env.ANTHROPIC_BASE_URL = await listen(model)
  wordpressUrl = await listen(wordpress)
  const response = await call('/api/sites', {
    url: wordpressUrl,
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
  const created = await call(`/api/sites/${siteId}/chats`, { text: 'hello' })
  const { id } = (await created.json()) as { id: number }
  const path = `/api/sites/${siteId}/chats/${id}`
  const view = async () => (await (await call(path)).json()) as ChatView
  return {
    view,
    path,
    run: async (text: string) => {
      const started = await call(`${path}/run`, { text })
      assert.equal(started.status, 202)
      return (await call(`${path}/events`)).text()
    },
  }
}

test('tool calls run without asking, and are saved with the reply', async () => {
  script = [{ tool: 'list-pages' }, { tool: 'delete-page' }, { text: 'Done.' }]
  const chat = await startChat()
  const events = (await chat.run('delete a page'))
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice(6)) as RunEvent)
  assert.deepEqual(toolCalls, ['list-pages', 'delete-page'])

  const { running, messages } = await chat.view()
  assert.equal(running, false)
  // The page does not load the chat again, so the events must hold all of it.
  const told = new Map(
    events.flatMap((event) =>
      event.type === 'saved' ? [[event.message.id, event.message]] : [],
    ),
  )
  assert.deepEqual([...told.values()], messages)
  assert.deepEqual(
    messages.flatMap(({ parts }) =>
      parts.map((part) =>
        part.type === 'text' ? part.text : [part.name, part.result?.text],
      ),
    ),
    ['delete a page', ['list-pages', 'done'], ['delete-page', 'done'], 'Done.'],
  )
})

test('a prompt can update WordPress', async () => {
  script = [{ tool: 'wp-manage-update-wordpress' }, { text: 'Done.' }]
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

test('Turnau and Shortsmith are read, and say why they cannot work', async () => {
  const url = `http://127.0.0.1:${(wordpress.address() as AddressInfo).port}`
  const site = { url, username: 'admin', appPassword: 'secret' }
  assert.deepEqual(await getTurnau(site, { status: 'idea' }), {
    report: { status: 'idea', search: '', page: '1', limit: '20' },
  })
  assert.deepEqual(await getTurnau({ ...site, url: `${url}/plain` }), {
    missing: 'connector',
  })
  assert.deepEqual(await getShortsmith(site), { missing: 'plugin' })
  await assert.rejects(addShortsmithJob(site, { kind: 'run' }), /No channel/)
})

test('Turnau suggests keywords, retries failed ones and shows a month', async () => {
  const path = `/api/sites/${siteId}/turnau`
  const ideas = await call(`${path}/ideas`, { topic: ' coffee ' })
  assert.deepEqual(await ideas.json(), { topic: 'coffee', count: 15 })
  assert.equal((await call(`${path}/ideas`, { count: 500 })).status, 400)

  assert.deepEqual(await (await call(`${path}/retry`, {})).json(), {
    queued: 25,
  })

  const month = async (query: string) =>
    (await call(`${path}/calendar${query}`)).json()
  assert.deepEqual(await month('?month=2027-01'), {
    report: { month: '2027-01' },
  })
  assert.deepEqual(await month(''), { report: { month: '' } })
  assert.equal((await call(`${path}/calendar?month=2027-13`)).status, 400)
})

test('the database is only cleaned after a backup', async () => {
  const path = `/api/sites/${siteId}/database-cleaner`
  const work = async (action: string, body: object) => {
    toolCalls.length = 0
    assert.equal((await call(`${path}/${action}`, body)).status, 202)
    const busy = await call(`${path}/${action}`, body)
    assert.equal(busy.status, 409)
    while (true) {
      const job = (await (await call(`${path}/job`)).json()) as DatabaseJob
      if (job.finishedAt) return job
      await sleep(20)
    }
  }
  // This fake site cannot be backed up.
  const failed = await work('purge', { kinds: ['revisions'] })
  assert.match(String(failed.error), /Nothing was deleted/)
  assert.deepEqual(toolCalls, [])
  const items = [{ name: 'a' }, { name: 'b' }, { name: 'c' }]
  const refused = await work('action', {
    kind: 'tables',
    action: 'delete',
    items,
  })
  assert.match(String(refused.error), /Nothing was deleted/)
  assert.deepEqual(toolCalls, [])

  const harmless = await work('purge', { kinds: ['tables_to_optimize'] })
  assert.equal(harmless.result, '3 cleaned up.')
  const partly = await work('purge', {
    kinds: ['tables_to_optimize', 'tables_to_repair'],
  })
  assert.equal(
    partly.error,
    '3 cleaned up, then tables to repair failed: Locked.',
  )
  const optimized = await work('action', {
    kind: 'tables',
    action: 'optimize',
    items,
  })
  assert.equal(
    optimized.result,
    '1 done. 1 left alone, because they belong to WordPress itself. 1 did not change.',
  )
  assert.equal((await call(`${path}/purge`, { kinds: ['../x'] })).status, 400)
})

test('several Turnau keywords change at once, within limits', async () => {
  const path = `/api/sites/${siteId}/turnau/bulk`
  const input = { action: 'delete', ids: [1, 2] }
  assert.deepEqual(await (await call(path, input)).json(), input)
  assert.equal((await call(path, { ...input, ids: [] })).status, 400)
  assert.equal((await call(path, { ...input, action: 'x' })).status, 400)
})

test('a new text of an article is only published after a review', async () => {
  const path = `/api/sites/${siteId}/turnau`
  const text = await call(`${path}/refresh-text?id=7`)
  assert.deepEqual(await text.json(), { id: '7' })
  assert.equal((await call(`${path}/refresh-text?id=x`)).status, 400)

  const input = { id: 7, time: 1798700000 }
  const published = await call(`${path}/refresh-publish`, input)
  assert.deepEqual(await published.json(), input)
  assert.equal((await call(`${path}/refresh-publish`, { id: 7 })).status, 400)

  const job = { kind: 'run', videoId: 'a', mode: 'x' }
  const refused = await call(`/api/sites/${siteId}/shortsmith/jobs`, job)
  assert.equal(refused.status, 400)
})

test('saving SEO fields leaves the others alone', async () => {
  const url = `http://127.0.0.1:${(wordpress.address() as AddressInfo).port}`
  const site = { url, username: 'admin', appPassword: 'secret' }
  await saveSeo(site, 7, { description: 'New', title: '' })
  assert.deepEqual(savedSeo, {
    objectType: 'post',
    objectID: 7,
    meta: { rank_math_description: 'New', rank_math_title: '' },
  })
})

test('a chat remembers its earlier messages', async () => {
  script = [{ text: 'Okay.' }, { text: 'Yes.' }]
  const chat = await startChat()
  await chat.run('my name is Budi')
  await chat.run('do you remember?')
  assert.match(JSON.stringify(requests.at(-1)?.messages), /my name is Budi/)
})

test('a site without the connector connects, but has no updates', async () => {
  const site = {
    url: `http://127.0.0.1:${(wordpress.address() as AddressInfo).port}/plain`,
    username: 'admin',
  }
  const wrong = await call('/api/sites', { ...site, appPassword: 'wrong' })
  assert.equal(wrong.status, 502)
  assert.match(await wrong.text(), /refused the login/)

  const created = await call('/api/sites', { ...site, appPassword: 'secret' })
  assert.equal(created.status, 201)
  const { id, mcpUrl } = (await created.json()) as SiteView
  // The default one, which follows the address of the site.
  assert.equal(mcpUrl, null)
  const status = await call(`/api/sites/${id}/status`)
  assert.equal(await status.json(), null)
  const update = await call(`/api/sites/${id}/tag-archives`, { indexed: true })
  assert.match(await update.text(), /needs the WP Manage Connector plugin/)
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
  script = [{ text: 'Hi.' }, { text: 'Hi.' }]
  const chat = await startChat()
  await chat.run('hello')
  assert.match(requests[0].model, /haiku/)

  assert.equal((await put(null)).status, 200)
  await chat.run('hello again')
  assert.doesNotMatch(requests[1].model, /haiku/)
})

test('Claude gets the tools of the site and nothing else', async () => {
  script = [{ text: 'Hi.' }]
  const chat = await startChat()
  await chat.run('hello')
  const names = requests[0].tools?.map(({ name }) => name)
  assert.deepEqual(
    // Claude Code adds this inert entry itself.
    names?.filter((name) => name !== 'DeferredToolPlaceholder').sort(),
    [
      'mcp__site__delete-page',
      'mcp__site__elementor-create-preview-link',
      'mcp__site__elementor-list-experiments',
      'mcp__site__elementor-manage-experiments',
      'mcp__site__list-pages',
      'mcp__site__wp-manage-check-updates',
      'mcp__site__wp-manage-database-items',
      'mcp__site__wp-manage-database-status',
      'mcp__site__wp-manage-index-status',
      'mcp__site__wp-manage-save-seo',
      'mcp__site__wp-manage-search-console',
      'mcp__site__wp-manage-security-status',
      'mcp__site__wp-manage-shortsmith-change-video',
      'mcp__site__wp-manage-shortsmith-run',
      'mcp__site__wp-manage-shortsmith-status',
      'mcp__site__wp-manage-turnau-add-keywords',
      'mcp__site__wp-manage-turnau-calendar',
      'mcp__site__wp-manage-turnau-change-keywords',
      'mcp__site__wp-manage-turnau-refresh-prepare',
      'mcp__site__wp-manage-turnau-refresh-status',
      'mcp__site__wp-manage-turnau-refresh-text',
      'mcp__site__wp-manage-turnau-retry-failed',
      'mcp__site__wp-manage-turnau-status',
      'mcp__site__wp-manage-turnau-suggest',
      'mcp__site__wp-manage-turnau-write',
      'mcp__site__wp-manage-unlock-ip',
      'mcp__site__wp-manage-update-plugin',
      'mcp__site__wp-manage-update-theme',
      'mcp__site__wp-manage-update-wordpress',
    ],
  )
})

test('changes are recorded with who made them and what failed', async () => {
  newCore = '7.3'
  await call('/api/updates', { siteIds: [siteId], only: 'core' })
  while (!findUpdateJob()?.finishedAt) await sleep(20)
  newCore = null
  await call(`/api/sites/${siteId}/unlock-ip`, { ip: '10.0.0.1' })
  script = [{ tool: 'list-pages' }, { tool: 'delete-page' }, { text: 'Done.' }]
  await (await startChat()).run('delete a page')

  const response = await call(`/api/sites/${siteId}/activities?limit=3`)
  const activities = (await response.json()) as Activity[]
  assert.deepEqual(
    activities.map(({ source, action, error }) => [source, action, error]),
    [
      ['prompt', 'delete-page', null],
      ['app', 'Unlock IP', 'Not locked'],
      ['app', 'Update WordPress', null],
    ],
  )
})

test('the latest results are kept for the main dashboard', async () => {
  await call(`/api/sites/${siteId}/status`)
  const overview = (await (await call('/api/overview')).json()) as Overview
  assert.equal(overview[siteId].status?.data?.core.version, '7.2')
  const [site] = db.select().from(sites).all()
  saveReport(site, 'merge-groups', [])
  const again = (await (await call('/api/overview')).json()) as object
  assert.doesNotMatch(JSON.stringify(again), /merge-groups/)
  db.delete(schema.reports).run()
})

test('the index check runs by itself and replaces the result at the end', async () => {
  const path = `/api/sites/${siteId}`
  const started = await call(`${path}/checks/index`, {})
  const first = (await started.json()) as CheckResult<IndexReport>
  assert.deepEqual([first.check?.running, first.report], [true, null])
  let status = first
  while (status.check?.running) {
    await sleep(20)
    status = (await (
      await call(`${path}/checks/index`)
    ).json()) as CheckResult<IndexReport>
  }
  assert.equal(status.check?.error, null)
  assert.equal(status.report?.pages.length, 7)
})

test('a prompt goes on without the browser, until the user stops it', async () => {
  script = [{ tool: 'list-pages' }, { text: 'Done.' }]
  const chat = await startChat()
  await call(`${chat.path}/run`, { text: 'hello' })
  // Nobody follows the events.
  assert.equal((await chat.view()).running, true)
  assert.equal((await call(`${chat.path}/run`, { text: 'again' })).status, 409)
  while ((await chat.view()).running) await sleep(50)
  assert.match(JSON.stringify((await chat.view()).messages), /Done/)

  script = [{ tool: 'delete-page' }, { text: 'Too far.' }]
  const stopped = await startChat()
  await call(`${stopped.path}/run`, { text: 'hello' })
  await call(`${stopped.path}/stop`, {})
  while ((await stopped.view()).running) await sleep(50)
  assert.doesNotMatch(JSON.stringify(await stopped.view()), /Too far/)
  assert.equal((await stopped.view()).error, null)
})

test('updates go on after a failure, and stop when the site breaks', async () => {
  const plugin = (name: string) => ({
    file: name,
    name,
    version: '1',
    newVersion: '2',
    canUpdate: true,
  })
  const [site] = db.select().from(sites).all()
  const finish = async () => {
    updated = []
    const { job } = startUpdates([site, { ...site, id: site.id }], {
      retryAfter: 0,
    })
    assert.throws(() => startUpdates([site]), /still running/)
    while (!job.finishedAt) await sleep(20)
    return job.items.map(({ state, error }) => [state, error])
  }
  installed = [plugin('failing'), plugin('b')]
  const failed = await finish()
  assert.deepEqual(updated, ['failing', 'b', 'failing', 'b'])
  assert.deepEqual(failed[0], ['failed', 'failing: Not possible'])

  installed = [plugin('breaker'), plugin('b')]
  const [broken, next] = await finish()
  assert.deepEqual(updated, ['breaker'])
  assert.match(String(broken[1]), /breaker broke the site.*HTTP 500/)
  assert.deepEqual(next, ['skipped', null])

  homeStatus = 200
  canRestore = true
  const [undone, later] = await finish()
  assert.deepEqual(updated, ['breaker', 'b'], 'the rest of the site goes on')
  assert.match(String(undone[1]), /is back and the site works again/)
  assert.deepEqual(later, ['skipped', null])
  canRestore = false

  homeStatus = 500
  const [closed] = await finish()
  assert.match(String(closed[1]), /is broken/)
  assert.deepEqual(updated, [])
  homeStatus = 200
  installed = []
})

test('two sites are updated at the same time, but not one site twice', async () => {
  const [site] = db.select().from(sites).all()
  const { id: _, ...copy } = site
  const other = db
    .insert(sites)
    .values({ ...copy, url: `${site.url}/other` })
    .returning()
    .get()
  const { job: first } = startUpdates([site])
  const { job: second, finished } = startUpdates([other])
  assert.throws(() => startUpdates([site]), /still running/)
  assert.throws(() => startUpdates([site, other]), /still running/)
  assert.equal(first.finishedAt, null)
  while (!first.finishedAt) await sleep(20)
  await finished
  assert.ok(second.finishedAt)

  const { job: again, finished: repeated } = startUpdates([site])
  assert.deepEqual(getUpdateJobs(), [second, again], 'one result for each site')
  await repeated
  db.delete(sites).where(eq(sites.id, other.id)).run()
})

test('themes are updated after plugins, and one update can be chosen', async () => {
  const update = { version: '1', newVersion: '2', canUpdate: true }
  installed = [{ file: 'a/a.php', name: 'A', ...update }]
  themes = [
    { slug: 'one', name: 'One', ...update },
    { slug: 'two', name: 'Two', ...update },
  ]
  const [site] = db.select().from(sites).all()
  const finish = async (only?: string) => {
    updated = []
    const { job } = startUpdates([site], { only })
    while (!job.finishedAt) await sleep(20)
    return [updated, job.items[0].error]
  }
  assert.deepEqual(await finish(), [['a/a.php', 'one', 'two'], null])
  assert.deepEqual(await finish('theme:two'), [['two'], null])
  assert.match(String((await finish('theme:gone'))[1]), /not available/)
  installed = []
  themes = []
})

test('the old WordPress comes back when the new one breaks the site', async () => {
  const [site] = db.select().from(sites).all()
  const finish = async () => {
    newCore = '7.3'
    toolCalls.length = 0
    const { job } = startUpdates([site], { only: 'core', retryAfter: 0 })
    while (!job.finishedAt) await sleep(20)
    newCore = null
    return job.items[0].error
  }
  canRestore = true
  assert.equal(await finish(), null)
  const agent = () => toolCalls.filter((name) => name.startsWith('agent'))
  assert.deepEqual(agent(), ['agent keep', 'agent commit'])

  coreBreaks = true
  assert.match(
    String(await finish()),
    /WordPress broke the site.*The old WordPress is back and the site works again/,
  )
  assert.deepEqual(agent(), [
    'agent keep',
    'agent swap',
    'agent wake',
    'agent commit',
  ])
  assert.equal(homeStatus, 200)

  canRestore = false
  assert.match(String(await finish()), /broke the site.*Repair it/)
  coreBreaks = false
  homeStatus = 200
})

test('an interrupted WordPress update is only undone on a broken site', async () => {
  const end = async (session: object) => {
    toolCalls.length = 0
    storeSession(sessionKey(siteId), {
      url: `${wordpressUrl}/agent`,
      key: 'k',
      ...session,
    })
    await endInterruptedSessions()
    return toolCalls.map((name) => name.replace('agent ', ''))
  }
  assert.deepEqual(await end({ core: 'kept' }), ['hash', 'commit'])
  const undone = ['hash', 'swap', 'wake', 'commit']
  assert.deepEqual(await end({ core: 'returning' }), undone)
  assert.deepEqual(await end({ isDone: true }), ['commit'])
  assert.deepEqual(await end({}), ['rollback', 'wake', 'commit'])

  const ending = end({})
  const [site] = db.select().from(sites).all()
  assert.throws(() => startUpdates([site]), /interrupted restore.*running/)
  await ending

  const failures = async () => {
    const response = await call(`/api/sites/${siteId}/activities`)
    return ((await response.json()) as Activity[]).filter(({ error }) =>
      error?.includes('Disk is full'),
    ).length
  }
  agentError = 'Disk is full'
  await end({})
  await endInterruptedSessions()
  assert.equal(await failures(), 1, 'the history tells a failure once')
  agentError = undefined
  toolCalls.length = 0
  const release = lockSites([siteId], 'Site restore', 'restore')
  await endInterruptedSessions()
  assert.deepEqual(toolCalls, [], 'a restore that runs keeps its session')
  release()
  await endInterruptedSessions()
  assert.deepEqual(toolCalls, ['agent rollback', 'agent wake', 'agent commit'])
  assert.equal(readSetting(sessionKey(siteId)), null)
})

test('nothing is changed on a site during a restore', async () => {
  const release = lockSites([siteId], 'Site restore', 'restore')
  const path = `/api/sites/${siteId}`
  toolCalls.length = 0
  for (const route of ['turnau/retry', 'seo-fields', 'chats']) {
    const response = await call(`${path}/${route}`, { text: 'x' })
    assert.equal(response.status, 409)
    assert.match(await response.text(), /being restored/)
  }
  assert.deepEqual(toolCalls, [])
  assert.equal((await call(`${path}/chats`)).status, 200)
  release()
  assert.equal((await call(`${path}/turnau/retry`, {})).status, 200)
})

test('known security problems of the installed version are found', async () => {
  const problem = (max_version: string, name = 'Hole') => ({
    operator: { max_version, max_operator: 'lt' },
    source: [
      { name: 'CVE-2026-1', link: 'https://cve.test' },
      { name, link: 'https://list.test' },
    ],
    impact: { cvss: { severity: 'h' } },
  })
  const plugin = (slug: string, version: string) => ({
    file: `${slug}/${slug}.php`,
    name: slug,
    version,
  })
  problems = { holes: [problem('1.10.0'), problem('1.9.0')] }
  installed = [plugin('holes', '1.9.2'), plugin('fine', '1')]
  const path = `/api/sites/${siteId}/vulnerabilities`
  const response = await call(path, {})
  const { data } = (await response.json()) as Stored<VulnerabilityReport>
  const issue = {
    title: 'Hole',
    link: 'https://list.test',
    severity: 'high',
    fixedIn: '1.10.0',
  }
  assert.deepEqual(data, {
    items: [
      {
        key: 'plugin:holes/holes.php',
        name: 'holes',
        version: '1.9.2',
        issues: [issue],
      },
    ],
    unchecked: [],
  })
  problems = {}
  installed = []
})

test('nothing is updated when the backup before it fails', async () => {
  const settings = {
    level: 3 as const,
    destination: 'local' as const,
    schedule: 'off' as const,
    keep: 2,
    s3: null,
    beforeUpdate: true,
    encrypt: false,
    password: '',
  }
  await saveBackupSettings(settings)
  newCore = '7.3'
  toolCalls.length = 0
  const [site] = db.select().from(sites).all()
  const { job } = startUpdates([site])
  while (!job.finishedAt) await sleep(20)
  assert.match(String(job.items[0].error), /Nothing was updated/)
  assert.deepEqual(toolCalls, [])
  const overview = (await (await call('/api/overview')).json()) as Overview
  const backup = overview[siteId].backup?.data as BackupStatus
  assert.equal(backup.last, null)
  assert.ok(backup.error)
  newCore = null
  await saveBackupSettings({ ...settings, beforeUpdate: false })
})

test('a site that is busy refuses other changes, and other sites do not', async () => {
  const [site] = db.select().from(sites).all()
  const release = lockSites([siteId], 'A test')
  await assert.rejects(setPluginActive(site, 'a/a.php', true), /still running/)
  const wait = await call(`/api/sites/${siteId}/restore-plugin`, {
    plugin: 'a/a.php',
  })
  assert.equal(wait.status, 409)
  lockSites([siteId + 1], 'Another test')()
  release()
})

test('a plugin that breaks the site is turned off again', async () => {
  const [site] = db.select().from(sites).all()
  activations = []
  // Waits for the real pause before a broken page is opened again.
  await assert.rejects(
    setPluginActive(site, 'bad/bad.php', true),
    /Activating bad broke the site.*is off again and the site works again/,
  )
  assert.deepEqual(activations, [true, false], 'an older connector')
  assert.equal(homeStatus, 200)

  canRestore = true
  await assert.rejects(
    setPluginActive(site, 'bad/bad.php', true),
    /works again/,
  )
  canRestore = false
  assert.deepEqual(activations, [true, false, true], 'with the recovery key')
  assert.equal(homeStatus, 200)
})

test('plugins from GitHub are installed and updated, and keep the token here', async () => {
  const github = async () =>
    (await (await call('/api/github')).json()) as GithubView
  const saveToken = (token: string) =>
    app.request('http://localhost/api/github', {
      method: 'PUT',
      headers: { host: 'localhost', 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
  const [turnau, shortsmith] = (await github()).plugins
  assert.match(String(turnau.error), /private repository/)
  assert.deepEqual([shortsmith.version, shortsmith.error], ['0.4.2', null])
  assert.equal((await saveToken('bad')).status, 400)
  assert.equal((await github()).hasToken, false)
  assert.equal((await saveToken('good')).status, 200)
  assert.doesNotMatch(JSON.stringify(await github()), /good/)

  const plugin = (file: string, version: string, more = {}) => ({
    file,
    name: file,
    version,
    newVersion: '99',
    autoUpdate: false,
    ...more,
  })
  const connector = (version: string) =>
    plugin('wp-manage-connector/wp-manage-connector.php', version, {
      self: true,
    })
  const offers = async () => {
    const response = await call(`/api/sites/${siteId}/status`)
    const { plugins } = (await response.json()) as SiteStatus
    return plugins
      .slice(1)
      .map(({ newVersion, canUpdate }) => [newVersion, canUpdate])
  }
  installed = [
    connector('1.10.0'),
    plugin('turnau-main/turnau.php', '0.4.1'),
    plugin('shortsmith/shortsmith.php', '0.4.2'),
  ]
  assert.deepEqual(await offers(), [
    ['0.4.2', false],
    [null, false],
  ])
  installed[0] = connector('1.11.0')
  assert.deepEqual((await offers())[0], ['0.4.2', true])

  const [site] = db.select().from(sites).all()
  await updateFromGithub(site)
  assert.deepEqual(sentPackages, [], 'automatic updates are off')
  installed[1] = plugin('turnau-main/turnau.php', '0.4.1', { autoUpdate: true })
  await offers()
  await updateFromGithub(site)
  const sent = {
    plugin: 'turnau-main/turnau.php',
    version: '0.4.2',
    package: Buffer.from('zip').toString('base64'),
  }
  assert.deepEqual(sentPackages, [sent])
  await updateFromGithub(site)
  assert.equal(sentPackages.length, 1, 'the same version is tried once')
  assert.equal(
    readSetting(`auto_update_tried:${site.url}:turnau-main/turnau.php`),
    '0.4.2',
    'also after a restart',
  )

  const tried = `auto_update_tried:${site.url}:turnau-main/turnau.php`
  const installPackage = routes['/wp-manage/v1/install-package']
  const tryAgain = async (stored: string | null) => {
    writeSetting(tried, stored)
    sentPackages = []
    await updateFromGithub(site)
    return sentPackages.length
  }
  routes['/wp-manage/v1/install-package'] = (message, url) => {
    installPackage(message, url)
    return { data: { message: 'Busy' }, status: 500 }
  }
  assert.equal(await tryAgain(null), 1)
  const waits = readSetting(tried)
  assert.match(String(waits), /^0\.4\.2 \d+$/)
  assert.equal(await tryAgain(waits), 0, 'a failure waits a day')
  assert.equal(await tryAgain('0.4.2 1'), 1, 'and is then tried again')
  routes['/wp-manage/v1/install-package'] = (message, url) => {
    homeStatus = 500
    return installPackage(message, url)
  }
  assert.equal(await tryAgain(null), 1)
  assert.equal(readSetting(tried), '0.4.2', 'what broke the site is not')
  homeStatus = 200
  routes['/wp-manage/v1/install-package'] = installPackage

  sentPackages = []
  routes['/wp-manage/v1/plugin-active'] = () => ({ data: { active: true } })
  const install = (file: string) =>
    call(`/api/sites/${siteId}/install-plugin`, { plugin: file })
  assert.equal((await install('turnau/turnau.php')).status, 200)
  assert.deepEqual(sentPackages, [{ ...sent, plugin: 'turnau/turnau.php' }])
  assert.equal((await install('other/other.php')).status, 404)
  routes['/wp-manage/v1/plugin-active'] = () => ({
    data: { message: '<p>Critical error.</p>' },
    status: 500,
  })
  assert.match(
    await (await install('turnau/turnau.php')).text(),
    /is installed, but could not be activated: Critical error\."/,
  )

  githubToken = 'Bearer renewed'
  await call(`/api/sites/${siteId}/status?refresh=1`)
  const [expired, open] = (await github()).plugins
  assert.match(String(expired.error), /refused the token/)
  assert.equal(open.version, '0.4.2', 'an expired token blocks nothing public')
  githubToken = 'Bearer good'

  githubDigest = 'sha256:0'
  assert.match(await (await install('turnau/turnau.php')).text(), /damaged/)
  assert.equal(sentPackages.length, 2)
  installed = []
})

test('an update that was cut off is reported at the next start', () => {
  const item = { siteId, error: null }
  const job: UpdateJob = {
    finishedAt: null,
    items: [
      { ...item, state: 'running', step: 'Updating A' },
      { ...item, state: 'waiting', step: null },
    ],
  }
  writeSetting('update_job', JSON.stringify([job]))
  closeInterruptedJobs()
  const [closed] = getUpdateJobs()
  assert.ok(closed?.finishedAt)
  assert.match(String(closed.items[0].error), /closed during.*Updating A/)
  assert.equal(closed.items[1].state, 'skipped')
})

test('Claude proposes SEO texts, and only for the asked posts', async () => {
  const texts = { title: 'Coffee', description: 'Text', focusKeyword: 'coffee' }
  const suggestions = [
    { postId: 7, ...texts },
    { postId: 8, ...texts },
  ]
  script = [{ json: { suggestions } }, { text: 'Finished.' }]
  const path = `/api/sites/${siteId}/seo-suggestions`
  const response = await call(path, { postIds: [7] })
  assert.deepEqual(await response.json(), [{ postId: 7, ...texts }])
})

test('merge proposals never name a post twice or one that is gone', async () => {
  const texts = { reason: 'Same', additions: '' }
  const groups = [
    { mainId: 1, otherIds: [2, 1, 99], ...texts },
    { mainId: 3, otherIds: [2], ...texts },
    { mainId: 98, otherIds: [4], ...texts },
  ]
  script = [{ json: { groups } }, { text: 'Finished.' }]
  const expected = [{ mainId: 1, otherIds: [2], ...texts }]
  const path = `/api/sites/${siteId}`
  const proposed = await call(`${path}/merge-suggestions`, {})
  assert.deepEqual(((await proposed.json()) as MergeOverview).groups, expected)
  const stored = await call(`${path}/merge-posts`)
  assert.deepEqual(((await stored.json()) as MergeOverview).groups, expected)
})

test('the app offers and installs updates of its own connector', async () => {
  const connector = 'wp-manage-connector/wp-manage-connector.php'
  const offer = async (version: string) => {
    installed = [{ file: connector, version, self: true }]
    const response = await call(`/api/sites/${siteId}/status`)
    const { plugins } = (await response.json()) as SiteStatus
    return { canUpdate: plugins[0].canUpdate, update: plugins[0].newVersion }
  }
  const latest = connectorVersion()
  assert.deepEqual(await offer('1.2.0'), { canUpdate: false, update: latest })
  assert.deepEqual(await offer(latest), { canUpdate: true, update: null })

  await offer('1.6.0')
  await call('/api/updates', {
    siteIds: [siteId],
    only: `plugin:${connector}`,
  })
  while (!findUpdateJob()?.finishedAt) await sleep(20)
  assert.equal(findUpdateJob()?.items[0].error, null)
  installed = []
  const { version, package: zip } = sentConnector as Record<string, string>
  assert.equal(version, latest)
  assert.ok(
    unzipSync(Buffer.from(zip, 'base64'))[connector],
    'the package has the plugin in its folder',
  )
})

test('a complete index check adds one point a day to the chart', async () => {
  const [site] = db.select().from(sites).all()
  db.delete(indexHistory).run()
  db.delete(schema.reports).run()
  assert.equal(indexCheck.isDue(site), true)
  await indexCheck.run(site)
  await indexCheck.run(site)
  assert.equal(indexCheck.isDue(site), false)
  const response = await call(`/api/sites/${siteId}/index-history`)
  const day = new Date().toISOString().slice(0, 10)
  assert.deepEqual(await response.json(), [{ day, indexed: 1, total: 7 }])
})

test('an index check that failed goes on where it stopped, a day later', async () => {
  const [site] = db.select().from(sites).all()
  db.delete(indexHistory).run()
  db.delete(schema.reports).run()
  indexFails = true
  await assert.rejects(indexCheck.run(site), /Quota/)
  assert.equal(indexCheck.isDue(site), false)
  indexFails = false
  await indexCheck.run(site)
  const status = await call(`/api/sites/${siteId}/checks/index`)
  assert.equal(
    ((await status.json()) as CheckResult<IndexReport>).report?.pages.length,
    7,
  )
})

test('a preview shows the page, and only from the site itself', async () => {
  const path = `/api/sites/${siteId}/preview/5`
  assert.equal((await call(path)).status, 502, 'the connector is missing')
  installed = [{ file: 'c', version: connectorVersion(), self: true }]
  previewUrl = `${wordpressUrl}/page`
  const preview = (await (await call(path)).json()) as PagePreview
  assert.match(preview.html, /<head><base href="http[^"]+" target="_blank">/)
  previewUrl = 'https://other.test/'
  assert.equal((await call(path)).status, 502)
  installed = []
})

test('the Atomic Editor is switched, and a change that failed is reported', async () => {
  const path = `/api/sites/${siteId}/atomic-editor`
  assert.deepEqual(await (await call(path)).json(), { active: false })
  const on = await call(path, { active: true })
  assert.deepEqual(await on.json(), { active: true })
  editorStuck = true
  assert.equal((await call(path, { active: false })).status, 502)
  editorStuck = false
})

test('a backup covers every table', () => {
  const tables = Object.values(schema).filter((value) => is(value, SQLiteTable))
  assert.deepEqual(new Set(TABLES), new Set(tables.map(getTableName)))
})

test('a backup restores the data, and a wrong file changes nothing', async () => {
  const names = async () =>
    ((await (await call('/api/sites')).json()) as { name: string }[]).map(
      ({ name }) => name,
    )
  const before = await names()
  const download = await call('/api/backup.db')
  const file = Buffer.from(await download.arrayBuffer()).toString('base64')

  db.update(sites).set({ name: 'Changed' }).run()
  const wrong = Buffer.from('not a database').toString('base64')
  assert.equal((await call('/api/restore', { file: wrong })).status, 400)
  assert.deepEqual(new Set(await names()), new Set(['Changed']))

  const restored = await call('/api/restore', { file })
  assert.equal(restored.status, 200)
  const result = (await restored.json()) as RestoreResult
  assert.deepEqual(result.lockedSites, [])
  assert.deepEqual(await names(), before)
  const chats = await call(`/api/sites/${siteId}/chats`)
  assert.ok(((await chats.json()) as unknown[]).length > 0)
  // The replaced data can be restored too.
  assert.ok(result.previous.startsWith(configDir))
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
  assert.equal(parse({ url: 'http://site.test' }).success, true)
  assert.equal(
    parse({ extraMcpUrl: 'https://evil.example/mcp' }).success,
    false,
  )
})
