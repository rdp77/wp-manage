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
const { isReadOnly } = await import('./mcp.ts')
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
const wordpress = createServer(async (request, response) => {
  const message = await readJson(request)
  const json = (data: unknown, status = 200) => {
    response.writeHead(status, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify(data))
  }
  if (request.url?.includes('/wp-manage/v1/status'))
    return json({ core: { version: '7.2' }, php: '8.3', plugins: [] })
  if (request.method !== 'POST') return json({}, 405)
  if (message.id === undefined) return response.writeHead(202).end()

  const reply = (result: unknown) =>
    json({ jsonrpc: '2.0', id: message.id, result })
  if (message.method === 'initialize')
    return reply({
      protocolVersion: message.params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: 'fake', version: '1' },
    })
  if (message.method === 'tools/list')
    return reply({
      tools: [
        {
          name: 'list-pages',
          inputSchema: { type: 'object' },
          annotations: { readOnlyHint: true },
        },
        { name: 'delete-page', inputSchema: { type: 'object' } },
      ],
    })
  if (message.method === 'tools/call') {
    toolCalls.push(message.params.name)
    return reply({ content: [{ type: 'text', text: 'done' }] })
  }
  json({
    jsonrpc: '2.0',
    id: message.id,
    error: { code: -32601, message: 'no' },
  })
})

let callCount = 0
/** Replies of the fake model, in order: a tool name, or text. */
let script: ({ tool: string } | { text: string })[] = []
let requests: { tools?: { name: string }[]; messages: unknown[] }[] = []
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
    start: (text: string) => call(`${path}/run`, { text }),
    run: async (text: string) => (await call(`${path}/run`, { text })).text(),
    approval: async () => {
      for (let i = 0; i < 200; i++) {
        const { approval } = await view()
        if (approval) return approval
        await new Promise((done) => setTimeout(done, 50))
      }
      throw new Error('no approval was requested')
    },
    answer: async (id: string, approve: boolean) =>
      (await call(`${path}/approval`, { id, approve })).status,
  }
}

test('read-only tools run at once, changes wait for approval', async () => {
  script = [{ tool: 'list-pages' }, { tool: 'delete-page' }, { text: 'Beres.' }]
  const chat = await startChat()
  const run = chat.run('hapus halaman')
  const approval = await chat.approval()
  assert.equal(approval.name, 'delete-page')
  assert.deepEqual(toolCalls, ['list-pages'])

  assert.equal(await chat.answer('something else', true), 409)
  assert.equal(await chat.answer(approval.id, true), 200)
  assert.match(await run, /Beres\./)
  assert.deepEqual(toolCalls, ['list-pages', 'delete-page'])
  assert.equal(await chat.answer(approval.id, true), 409)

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

test('a declined change never runs, and the chat remembers it', async () => {
  script = [{ tool: 'delete-page' }, { text: 'Oke.' }, { text: 'Ya.' }]
  const chat = await startChat()
  const run = chat.run('hapus')
  await chat.answer((await chat.approval()).id, false)
  await run
  assert.deepEqual(toolCalls, [])
  await chat.run('masih ingat?')
  assert.match(
    JSON.stringify(requests.at(-1)?.messages),
    /declined this action/,
  )
})

test('stopping a run never runs the waiting change', async () => {
  script = [{ tool: 'delete-page' }]
  const chat = await startChat()
  const response = await chat.start('hapus')
  const { id } = await chat.approval()
  await response.body?.cancel()
  while ((await chat.view()).running)
    await new Promise((done) => setTimeout(done, 50))
  assert.equal(await chat.answer(id, true), 409)
  assert.deepEqual(toolCalls, [])
})

test('Claude gets the tools of the site and nothing else', async () => {
  script = [{ text: 'Hai.' }]
  const chat = await startChat()
  await chat.run('halo')
  const names = requests[0].tools?.map(({ name }) => name)
  assert.deepEqual(
    // Claude Code adds this inert entry itself.
    names?.filter((name) => name !== 'DeferredToolPlaceholder').sort(),
    ['mcp__site__delete-page', 'mcp__site__list-pages'],
  )
})

test('misleading read-only hints still need approval', () => {
  const annotations = { readOnlyHint: true, destructiveHint: false }
  const check = (name: string) => isReadOnly({ name, annotations })
  assert.equal(check('elementor-get-page-structure'), true)
  assert.equal(check('elementor-manage-site-parts'), false)
  assert.equal(check('elementor-manage-form-submissions'), false)
  assert.equal(check('wp-manage-list-content'), true)
  assert.equal(check('mcp-adapter-get-ability-info'), true)
  assert.equal(check('elementor-find-icons'), true)
  assert.equal(check('get-or-create-page'), false)
  assert.equal(isReadOnly({ name: 'get-page' }), false)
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
