import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { and, desc, eq } from 'drizzle-orm'
import { strToU8, zipSync } from 'fflate'
import { type Context, Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import type { SiteView } from '../shared/types.ts'
import { forgetSession, runChat, viewChat } from './chat.ts'
import { getClaudeSettings, listModels, setModel } from './claude.ts'
import { db } from './db.ts'
import { withTools } from './mcp.ts'
import { chats, type Site, sites } from './schema.ts'
import { getSearchReport } from './search-console.ts'
import { siteInput } from './site-input.ts'
import * as wordpress from './wordpress.ts'

class HttpError extends Error {
  readonly status: 400 | 403 | 404 | 409
  constructor(status: 400 | 403 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '[::1]'])

export const app = new Hono()

app.onError((error, c) => {
  if (error instanceof HttpError)
    return c.json({ message: error.message }, error.status)
  if (error instanceof z.ZodError)
    return c.json({ message: error.issues[0]?.message }, 400)
  if (error instanceof wordpress.WordPressError)
    return c.json({ message: error.message }, 502)
  console.error(error)
  return c.json({ message: 'Terjadi error di aplikasi.' }, 500)
})

// The app has no login: it only serves this computer. These checks keep other
// websites open in the same browser from using it.
app.use('/api/*', async (c, next) => {
  const host = c.req.header('host') ?? ''
  if (!LOCAL_NAMES.has(URL.parse(`http://${host}`)?.hostname ?? ''))
    throw new HttpError(403, 'Aplikasi ini hanya bisa dibuka dari localhost.')
  const origin = c.req.header('origin')
  if (origin && URL.parse(origin)?.host !== host)
    throw new HttpError(403, 'Permintaan dari situs lain ditolak.')
  if (
    c.req.method !== 'GET' &&
    !c.req.header('content-type')?.startsWith('application/json')
  )
    throw new HttpError(400, 'Permintaan harus berupa JSON.')
  await next()
})

const body = async <T extends z.ZodType>(c: Context, schema: T) =>
  schema.parse(await c.req.json().catch(() => null))

function findSite(c: Context): Site {
  const id = Number(c.req.param('siteId'))
  const site = db.select().from(sites).where(eq(sites.id, id)).get()
  if (!site) throw new HttpError(404, 'Situs tidak ditemukan.')
  return site
}

function findChat(c: Context) {
  const site = findSite(c)
  const chat = db
    .select()
    .from(chats)
    .where(
      and(
        eq(chats.id, Number(c.req.param('chatId'))),
        eq(chats.siteId, site.id),
      ),
    )
    .get()
  if (!chat) throw new HttpError(404, 'Percakapan tidak ditemukan.')
  return { site, chat }
}

// Never includes the application password.
const viewSite = (site: Site): SiteView => ({
  id: site.id,
  name: site.name,
  url: site.url,
  username: site.username,
  mcpUrl: site.mcpUrl,
  extraMcpUrl: site.extraMcpUrl,
})

function assertUrlFree(url: string, ownId?: number) {
  const other = db.select().from(sites).where(eq(sites.url, url)).get()
  if (other && other.id !== ownId)
    throw new HttpError(409, 'Situs ini sudah ada di daftar.')
}

app.get('/api/connector.zip', (c) => {
  const path = 'wp-manage-connector/wp-manage-connector.php'
  const source = readFileSync(
    fileURLToPath(new URL(`../wordpress/${path}`, import.meta.url)),
    'utf8',
  )
  c.header('Content-Type', 'application/zip')
  c.header(
    'Content-Disposition',
    'attachment; filename="wp-manage-connector.zip"',
  )
  return c.body(new Uint8Array(zipSync({ [path]: strToU8(source) })))
})

app.get('/api/claude', (c) => c.json(getClaudeSettings()))

app.get('/api/claude/models', async (c) => c.json(await listModels()))

app.put('/api/claude', async (c) => {
  const { model } = await body(c, z.object({ model: z.string().nullable() }))
  if (model !== null && !(await listModels()).some(({ id }) => id === model))
    throw new HttpError(400, 'Model ini tidak tersedia di Claude Code.')
  setModel(model)
  return c.json(getClaudeSettings())
})

app.get('/api/recent-chats', (c) =>
  c.json(
    db
      .select({
        id: chats.id,
        title: chats.title,
        siteId: sites.id,
        siteName: sites.name,
      })
      .from(chats)
      .innerJoin(sites, eq(chats.siteId, sites.id))
      .orderBy(desc(chats.id))
      .limit(5)
      .all(),
  ),
)

app.get('/api/sites', (c) =>
  c.json(db.select().from(sites).orderBy(sites.name).all().map(viewSite)),
)

app.post('/api/sites', async (c) => {
  const input = await body(c, siteInput)
  if (!input.appPassword) throw new HttpError(400, 'Isi Application Password.')
  assertUrlFree(input.url)
  await wordpress.checkConnection(input)
  return c.json(viewSite(db.insert(sites).values(input).returning().get()), 201)
})

app.get('/api/sites/:siteId', (c) => c.json(viewSite(findSite(c))))

app.put('/api/sites/:siteId', async (c) => {
  const site = findSite(c)
  const input = await body(c, siteInput)
  // Never send a stored password to a different server.
  if (
    !input.appPassword &&
    new URL(input.url).origin !== new URL(site.url).origin
  )
    throw new HttpError(
      400,
      'Alamat situs berubah. Isi Application Password lagi.',
    )
  assertUrlFree(input.url, site.id)
  const changed = {
    ...input,
    appPassword: input.appPassword || site.appPassword,
  }
  await wordpress.checkConnection(changed)
  return c.json(
    viewSite(
      db
        .update(sites)
        .set(changed)
        .where(eq(sites.id, site.id))
        .returning()
        .get(),
    ),
  )
})

app.delete('/api/sites/:siteId', async (c) => {
  const site = findSite(c)
  const owned = db.select().from(chats).where(eq(chats.siteId, site.id)).all()
  await Promise.all(owned.map(forgetSession))
  db.delete(sites).where(eq(sites.id, site.id)).run()
  return c.json({})
})

app.get('/api/sites/:siteId/status', async (c) =>
  c.json(
    await wordpress.getStatus(findSite(c), c.req.query('refresh') === '1'),
  ),
)

app.get('/api/sites/:siteId/search-console', async (c) =>
  c.json(await getSearchReport(findSite(c))),
)

app.get('/api/sites/:siteId/seo', async (c) =>
  c.json(await wordpress.getSeo(findSite(c))),
)

app.post('/api/sites/:siteId/seo-audit', async (c) =>
  c.json(await wordpress.getSeo(findSite(c), true)),
)

app.get('/api/sites/:siteId/security', async (c) =>
  c.json(await wordpress.getSecurity(findSite(c))),
)

app.post('/api/sites/:siteId/unlock-ip', async (c) => {
  const { ip } = await body(c, z.object({ ip: z.string().min(1) }))
  await wordpress.unlockIp(findSite(c), ip)
  return c.json({})
})

app.post('/api/sites/:siteId/update-core', async (c) =>
  c.json(await wordpress.updateCore(findSite(c))),
)

app.post('/api/sites/:siteId/upgrade-database', async (c) => {
  await wordpress.upgradeDatabase(findSite(c))
  return c.json({})
})

const pluginInput = z.object({ plugin: z.string().min(1) })

app.post('/api/sites/:siteId/update-plugin', async (c) => {
  const { plugin } = await body(c, pluginInput)
  await wordpress.updatePlugin(findSite(c), plugin)
  return c.json({})
})

app.post('/api/sites/:siteId/plugin-active', async (c) => {
  const input = await body(c, pluginInput.extend({ active: z.boolean() }))
  await wordpress.setPluginActive(findSite(c), input.plugin, input.active)
  return c.json({})
})

app.post('/api/sites/:siteId/plugin-auto-update', async (c) => {
  const input = await body(c, pluginInput.extend({ enabled: z.boolean() }))
  await wordpress.setPluginAutoUpdate(findSite(c), input.plugin, input.enabled)
  return c.json({})
})

app.get('/api/sites/:siteId/tools', async (c) =>
  c.json(await withTools(findSite(c), async (tools) => [...tools.keys()])),
)

app.get('/api/sites/:siteId/chats', (c) =>
  c.json(
    db
      .select({ id: chats.id, title: chats.title })
      .from(chats)
      .where(eq(chats.siteId, findSite(c).id))
      .orderBy(desc(chats.id))
      .all(),
  ),
)

const promptText = z.string().trim().min(1, 'Tulis prompt dulu.').max(50_000)

app.post('/api/sites/:siteId/chats', async (c) => {
  const site = findSite(c)
  const { text } = await body(c, z.object({ text: promptText }))
  const title = text.split('\n', 1)[0].slice(0, 80)
  const chat = db
    .insert(chats)
    .values({ siteId: site.id, title })
    .returning()
    .get()
  return c.json({ id: chat.id }, 201)
})

app.get('/api/sites/:siteId/chats/:chatId', (c) =>
  c.json(viewChat(findChat(c).chat)),
)

app.delete('/api/sites/:siteId/chats/:chatId', async (c) => {
  const { chat } = findChat(c)
  await forgetSession(chat)
  db.delete(chats).where(eq(chats.id, chat.id)).run()
  return c.json({})
})

app.post('/api/sites/:siteId/chats/:chatId/run', async (c) => {
  const { site, chat } = findChat(c)
  const { text } = await body(c, z.object({ text: promptText }))
  return streamSSE(c, async (stream) => {
    const abort = new AbortController()
    stream.onAbort(() => abort.abort())
    await runChat(
      chat,
      site,
      text,
      (event) => stream.writeSSE({ data: JSON.stringify(event) }),
      abort.signal,
    )
  })
})

app.all('/api/*', () => {
  throw new HttpError(404, 'Alamat API tidak ditemukan.')
})
