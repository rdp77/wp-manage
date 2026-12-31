import { desc, eq, inArray } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import type { SiteView } from '../shared/types.ts'
import { recordRequests } from './activity.ts'
import { createBackup, restoreBackup } from './backup.ts'
import { forgetSession, isAnyChatRunning } from './chat.ts'
import { assertChatsIdle, chatRoutes } from './chat-routes.ts'
import { getClaudeSettings, listModels, setModel } from './claude.ts'
import * as connector from './connector.ts'
import { connectorZip } from './connector-zip.ts'
import { db } from './db.ts'
import { saveGithubToken, viewGithub } from './github-plugins.ts'
import { readClosed } from './heartbeat.ts'
import { body, findSite, HttpError } from './http.ts'
import { withTools } from './mcp.ts'
import { forgetReports, getOverview } from './reports.ts'
import { chats, type Site, sites } from './schema.ts'
import { cancelBackupJob, getBackupJob } from './site-backup/job.ts'
import {
  backupSettingsInput,
  saveBackupSettings,
  viewBackupSettings,
} from './site-backup/settings.ts'
import { defaultMcpUrl, siteInput } from './site-input.ts'
import {
  assertNotRestoring,
  assertSiteFree,
  assertSitesFree,
} from './site-lock.ts'
import { siteRoutes } from './site-routes.ts'
import { getUpdateJobs, startUpdates } from './update-job.ts'
import { kumaInput, saveKuma, viewKuma } from './uptime-kuma.ts'
import { WordPressError } from './wordpress.ts'

const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '[::1]'])

export const app = new Hono()

app.onError((error, c) => {
  if (error instanceof HttpError)
    return c.json({ message: error.message }, error.status)
  if (error instanceof z.ZodError)
    return c.json({ message: error.issues[0]?.message }, 400)
  if (error instanceof WordPressError)
    return c.json({ message: error.message }, 502)
  console.error(error)
  return c.json({ message: 'Something went wrong in the app.' }, 500)
})

// The app has no login: it only serves this computer. These checks keep other
// websites open in the same browser from using it.
app.use('/api/*', async (c, next) => {
  const host = c.req.header('host') ?? ''
  if (!LOCAL_NAMES.has(URL.parse(`http://${host}`)?.hostname ?? ''))
    throw new HttpError(403, 'This app only opens from localhost.')
  const origin = c.req.header('origin')
  if (origin && URL.parse(origin)?.host !== host)
    throw new HttpError(403, 'Requests from other websites are refused.')
  if (
    c.req.method !== 'GET' &&
    !c.req.header('content-type')?.startsWith('application/json')
  )
    throw new HttpError(400, 'The request must be JSON.')
  await next()
})

app.use('/api/sites/*', recordRequests)

// Never includes the application password.
const viewSite = (site: Site): SiteView => ({
  id: site.id,
  name: site.name,
  url: site.url,
  username: site.username,
  // So a new address of the site also changes the default.
  mcpUrl: site.mcpUrl === defaultMcpUrl(site.url) ? null : site.mcpUrl,
  extraMcpUrl: site.extraMcpUrl,
})

function assertUrlFree(url: string, ownId?: number) {
  const other = db.select().from(sites).where(eq(sites.url, url)).get()
  if (other && other.id !== ownId)
    throw new HttpError(409, 'This site is already in the list.')
}

app.get('/api/connector.zip', (c) => {
  c.header('Content-Type', 'application/zip')
  c.header(
    'Content-Disposition',
    'attachment; filename="wp-manage-connector.zip"',
  )
  return c.body(connectorZip())
})

app.get('/api/backup.db', (c) => {
  const day = new Date().toISOString().slice(0, 10)
  c.header('Content-Type', 'application/vnd.sqlite3')
  c.header('Content-Disposition', `attachment; filename="wp-manage-${day}.db"`)
  return c.body(createBackup())
})

app.post('/api/restore', async (c) => {
  // The file, as base64.
  const { file } = await body(c, z.object({ file: z.string().min(1) }))
  if (isAnyChatRunning())
    throw new HttpError(409, 'Wait until the running prompt is done.')
  assertSitesFree()
  return c.json(restoreBackup(Buffer.from(file, 'base64')))
})

app.get('/api/claude', (c) => c.json(getClaudeSettings()))

app.get('/api/claude/models', async (c) => c.json(await listModels()))

app.put('/api/claude', async (c) => {
  const { model } = await body(c, z.object({ model: z.string().nullable() }))
  if (model !== null && !(await listModels()).some(({ id }) => id === model))
    throw new HttpError(400, 'This model is not available in Claude Code.')
  setModel(model)
  return c.json(getClaudeSettings())
})

app.get('/api/overview', (c) => c.json(getOverview()))

app.get('/api/uptime-kuma', async (c) => c.json(await viewKuma()))

app.put('/api/uptime-kuma', async (c) => {
  await saveKuma(await body(c, kumaInput))
  return c.json(await viewKuma())
})

app.get('/api/github', async (c) => c.json(await viewGithub()))

app.put('/api/github', async (c) => {
  const { token } = await body(c, z.object({ token: z.string().trim() }))
  await saveGithubToken(token)
  return c.json(await viewGithub())
})

app.get('/api/closed', (c) => c.json(readClosed()))

app.get('/api/backup-job', (c) => c.json(getBackupJob()))

app.post('/api/backup-job/cancel', (c) => {
  cancelBackupJob()
  return c.json(getBackupJob())
})

app.get('/api/backup-settings', (c) => c.json(viewBackupSettings()))

app.put('/api/backup-settings', async (c) => {
  await saveBackupSettings(await body(c, backupSettingsInput))
  return c.json(viewBackupSettings())
})

app.get('/api/updates', (c) => c.json(getUpdateJobs()))

app.post('/api/updates', async (c) => {
  const { siteIds, only } = await body(
    c,
    z.object({
      siteIds: z.array(z.number().int()).min(1),
      only: z.string().min(1).optional(),
    }),
  )
  const chosen = db.select().from(sites).where(inArray(sites.id, siteIds)).all()
  if (!chosen.length) throw new HttpError(404, 'Site not found.')
  startUpdates(chosen, { only })
  return c.json(getUpdateJobs(), 202)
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
  if (!input.appPassword)
    throw new HttpError(400, 'Enter the Application Password.')
  assertUrlFree(input.url)
  await connector.checkConnection(input)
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
      'The site address changed. Enter the Application Password again.',
    )
  assertUrlFree(input.url, site.id)
  const changed = {
    ...input,
    appPassword: input.appPassword || site.appPassword,
  }
  await connector.checkConnection(changed)
  if (input.url !== site.url) forgetReports(site)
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
  assertChatsIdle(owned)
  assertSiteFree(site.id)
  await Promise.all(owned.map(forgetSession))
  db.delete(sites).where(eq(sites.id, site.id)).run()
  return c.json({})
})

// Before all routes that change something on the site, also those of the chats below.
app.post('/api/sites/:siteId/*', async (c, next) => {
  assertNotRestoring(findSite(c).id)
  await next()
})

app.route('/api/sites/:siteId', siteRoutes)
app.route('/api/sites/:siteId', chatRoutes)

app.get('/api/sites/:siteId/tools', async (c) =>
  c.json(await withTools(findSite(c), async (tools) => [...tools.keys()])),
)

app.all('/api/*', () => {
  throw new HttpError(404, 'API address not found.')
})
