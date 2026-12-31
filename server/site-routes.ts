import { Hono } from 'hono'
import { z } from 'zod'
import { listActivities } from './activity.ts'
import { isAnyChatRunning } from './chat.ts'
import * as connector from './connector.ts'
import * as contentPlugins from './content-plugins.ts'
import { getAtomicEditor, setAtomicEditor } from './elementor.ts'
import { body, findSite, HttpError } from './http.ts'
import { getIndexHistory, indexCheck } from './index-status.ts'
import { linkCheck } from './link-check.ts'
import {
  getMergeOverview,
  mergeInput,
  mergePosts,
  restorePost,
  suggestMerges,
} from './merge.ts'
import { getPreview } from './preview.ts'
import { readReport, saveReport } from './reports.ts'
import { getSearchReport } from './search-console.ts'
import {
  getSeoPosts,
  seoFieldsInput,
  suggestionsInput,
  suggestSeo,
} from './seo-suggestions.ts'
import { startBackup, startRestore } from './site-backup/job.ts'
import { listBackups, removeBackup } from './site-backup/store.ts'
import { assertSiteFree } from './site-lock.ts'
import { speedCheck } from './speed-check.ts'
import { installPlugin, restoreExtension, setPluginActive } from './updates.ts'
import { checkVulnerabilities } from './vulnerabilities.ts'

/** What the app reads from a site and changes on it, below /api/sites/:siteId. */
export const siteRoutes = new Hono()

siteRoutes.get('/status', async (c) => {
  const site = findSite(c)
  const status = await connector.getStatus(site, c.req.query('refresh') === '1')
  return c.json(saveReport(site, 'status', status))
})

siteRoutes.get('/search-console', async (c) => {
  const site = findSite(c)
  return c.json(saveReport(site, 'search-console', await getSearchReport(site)))
})

siteRoutes.get('/seo', async (c) => {
  const site = findSite(c)
  return c.json(saveReport(site, 'seo', await connector.getSeo(site)))
})

siteRoutes.post('/seo-audit', async (c) => {
  const site = findSite(c)
  return c.json(saveReport(site, 'seo', await connector.getSeo(site, true)))
})

siteRoutes.get('/security', async (c) => {
  const site = findSite(c)
  return c.json(saveReport(site, 'security', await connector.getSecurity(site)))
})

siteRoutes.post('/unlock-ip', async (c) => {
  const { ip } = await body(c, z.object({ ip: z.string().min(1) }))
  await connector.unlockIp(findSite(c), ip)
  return c.json({})
})

siteRoutes.get('/turnau', async (c) =>
  c.json(await contentPlugins.getTurnau(findSite(c))),
)

siteRoutes.post('/turnau/keywords', async (c) =>
  c.json(
    await contentPlugins.addTurnauKeywords(
      findSite(c),
      await body(c, contentPlugins.turnauKeywordsInput),
    ),
  ),
)

siteRoutes.post('/turnau/write', async (c) =>
  c.json(
    await contentPlugins.writeTurnau(
      findSite(c),
      await body(c, contentPlugins.turnauWriteInput),
    ),
  ),
)

siteRoutes.post('/turnau/ideas', async (c) =>
  c.json(
    await contentPlugins.suggestTurnauKeywords(
      findSite(c),
      await body(c, contentPlugins.turnauIdeasInput),
    ),
  ),
)

siteRoutes.post('/turnau/retry', async (c) =>
  c.json(await contentPlugins.retryTurnau(findSite(c))),
)

siteRoutes.get('/turnau/calendar', async (c) =>
  c.json(
    await contentPlugins.getTurnauCalendar(
      findSite(c),
      contentPlugins.turnauCalendarQuery.parse(c.req.query()),
    ),
  ),
)

siteRoutes.get('/shortsmith', async (c) =>
  c.json(await contentPlugins.getShortsmith(findSite(c))),
)

siteRoutes.post('/shortsmith/jobs', async (c) =>
  c.json(
    await contentPlugins.addShortsmithJob(
      findSite(c),
      await body(c, contentPlugins.shortsmithJobInput),
    ),
  ),
)

siteRoutes.post('/upgrade-database', async (c) => {
  await connector.upgradeDatabase(findSite(c))
  return c.json({})
})

const pluginInput = z.object({ plugin: z.string().min(1) })

siteRoutes.post('/restore-plugin', async (c) => {
  await restoreExtension(findSite(c), await body(c, pluginInput))
  return c.json({})
})

const themeInput = z.object({ theme: z.string().min(1) })

siteRoutes.post('/restore-theme', async (c) => {
  await restoreExtension(findSite(c), await body(c, themeInput))
  return c.json({})
})

siteRoutes.post('/theme-auto-update', async (c) => {
  const input = await body(c, themeInput.extend({ enabled: z.boolean() }))
  await connector.setThemeAutoUpdate(findSite(c), input.theme, input.enabled)
  return c.json({})
})

siteRoutes.post('/plugin-active', async (c) => {
  const input = await body(c, pluginInput.extend({ active: z.boolean() }))
  await setPluginActive(findSite(c), input.plugin, input.active)
  return c.json({})
})

siteRoutes.post('/install-plugin', async (c) => {
  const { plugin } = await body(c, pluginInput)
  await installPlugin(findSite(c), plugin)
  return c.json({})
})

siteRoutes.post('/plugin-auto-update', async (c) => {
  const input = await body(c, pluginInput.extend({ enabled: z.boolean() }))
  await connector.setPluginAutoUpdate(findSite(c), input.plugin, input.enabled)
  return c.json({})
})

siteRoutes.get('/index-history', (c) => c.json(getIndexHistory(findSite(c))))

const checks = { index: indexCheck, links: linkCheck, speed: speedCheck }

function findCheck(name: string) {
  if (!Object.hasOwn(checks, name)) throw new HttpError(404, 'Unknown check.')
  return checks[name as keyof typeof checks]
}

siteRoutes.get('/checks/:name', (c) =>
  c.json(findCheck(c.req.param('name')).status(findSite(c))),
)

siteRoutes.post('/checks/:name', (c) => {
  const site = findSite(c)
  const check = findCheck(c.req.param('name'))
  // Goes on without the browser. The status tells how it ends.
  check
    .run(site)
    .catch((error) =>
      console.warn(`A check of ${site.url} failed:`, error.message),
    )
  return c.json(check.status(site))
})

siteRoutes.get('/vulnerabilities', (c) =>
  c.json(readReport(findSite(c), 'vulnerabilities') ?? null),
)

siteRoutes.post('/vulnerabilities', async (c) => {
  const site = findSite(c)
  await checkVulnerabilities(site)
  return c.json(readReport(site, 'vulnerabilities') ?? null)
})

siteRoutes.get('/seo-posts', async (c) =>
  c.json(await getSeoPosts(findSite(c))),
)

siteRoutes.post('/seo-suggestions', async (c) => {
  const { postIds } = await body(c, suggestionsInput)
  return c.json(await suggestSeo(findSite(c), postIds))
})

siteRoutes.post('/seo-fields', async (c) => {
  const { postId, ...fields } = await body(c, seoFieldsInput)
  await connector.saveSeo(findSite(c), postId, fields)
  return c.json({})
})

siteRoutes.get('/merge-posts', async (c) =>
  c.json(await getMergeOverview(findSite(c))),
)

siteRoutes.post('/merge-suggestions', async (c) =>
  c.json(await suggestMerges(findSite(c))),
)

siteRoutes.post('/merge-posts', async (c) => {
  await mergePosts(findSite(c), await body(c, mergeInput))
  return c.json({})
})

siteRoutes.post('/restore-post', async (c) => {
  const { id } = await body(c, z.object({ id: z.number().int().positive() }))
  await restorePost(findSite(c), id)
  return c.json({})
})

siteRoutes.get('/backups', async (c) => c.json(await listBackups(findSite(c))))

siteRoutes.post('/backups', (c) => c.json(startBackup(findSite(c)).job, 202))

siteRoutes.post('/restore-backup', async (c) => {
  const site = findSite(c)
  const { name, files, database } = await body(
    c,
    z
      .object({ name: z.string(), files: z.boolean(), database: z.boolean() })
      .refine(
        (input) => input.files || input.database,
        'Choose what to restore.',
      ),
  )
  if (isAnyChatRunning())
    throw new HttpError(409, 'Wait until the running prompt is done.')
  return c.json(startRestore(site, name, { files, database }).job, 202)
})

siteRoutes.post('/delete-backup', async (c) => {
  const { name } = await body(c, z.object({ name: z.string() }))
  const site = findSite(c)
  assertSiteFree(site.id)
  await removeBackup(site, name)
  return c.json({})
})

siteRoutes.get('/tag-archives', async (c) =>
  c.json(await connector.getTagArchives(findSite(c))),
)

siteRoutes.post('/tag-archives', async (c) => {
  const { indexed } = await body(c, z.object({ indexed: z.boolean() }))
  return c.json(await connector.setTagArchives(findSite(c), indexed))
})

siteRoutes.get('/atomic-editor', async (c) =>
  c.json(await getAtomicEditor(findSite(c))),
)

siteRoutes.post('/atomic-editor', async (c) => {
  const { active } = await body(c, z.object({ active: z.boolean() }))
  return c.json(await setAtomicEditor(findSite(c), active))
})

siteRoutes.get('/preview/:postId', async (c) => {
  const postId = z.coerce.number().int().positive().parse(c.req.param('postId'))
  return c.json(await getPreview(findSite(c), postId))
})

siteRoutes.get('/activities', (c) => {
  const { limit } = z
    .object({ limit: z.coerce.number().int().min(1).max(500).default(100) })
    .parse(c.req.query())
  return c.json(listActivities(findSite(c), limit))
})
