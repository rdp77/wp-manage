import { type Context, Hono } from 'hono'
import type { z } from 'zod'
import { callConnector } from './connector.ts'
import * as contentPlugins from './content-plugins.ts'
import * as database from './database-cleaner.ts'
import { body, findSite } from './http.ts'

/** The pages of Turnau, Shortsmith and Advanced Database Cleaner, below /api/sites/:siteId. */
export const pluginRoutes = new Hono()

const query = <T extends z.ZodType>(c: Context, schema: T) =>
  schema.parse(c.req.query())

/** Sends the checked input to the same route of the connector. */
const forward = (path: string, schema?: z.ZodType<Record<string, unknown>>) =>
  pluginRoutes.post(path, async (c) =>
    c.json(
      await callConnector<object>(
        findSite(c),
        path.slice(1),
        schema ? await body(c, schema) : {},
      ),
    ),
  )

pluginRoutes.get('/turnau', async (c) =>
  c.json(
    await contentPlugins.getTurnau(
      findSite(c),
      query(c, contentPlugins.turnauQuery),
    ),
  ),
)
pluginRoutes.get('/turnau/calendar', async (c) =>
  c.json(
    await contentPlugins.getTurnauCalendar(
      findSite(c),
      query(c, contentPlugins.turnauCalendarQuery),
    ),
  ),
)
pluginRoutes.get('/turnau/log', async (c) =>
  c.json(
    await contentPlugins.readLog(
      findSite(c),
      'turnau',
      query(c, contentPlugins.logQuery),
    ),
  ),
)
forward('/turnau/keywords', contentPlugins.turnauKeywordsInput)
forward('/turnau/write', contentPlugins.turnauWriteInput)
forward('/turnau/ideas', contentPlugins.turnauIdeasInput)
forward('/turnau/retry')
forward('/turnau/bulk', contentPlugins.turnauBulkInput)
forward('/turnau/recipe', contentPlugins.turnauRecipeInput)
forward('/turnau/delete-recipe', contentPlugins.recipeIdInput)
forward('/turnau/resume')
forward('/turnau/clear-log')
pluginRoutes.get('/turnau/refresh', async (c) =>
  c.json(await contentPlugins.getTurnauRefresh(findSite(c))),
)
pluginRoutes.get('/turnau/refresh-text', async (c) =>
  c.json(
    await contentPlugins.getTurnauRefreshText(
      findSite(c),
      query(c, contentPlugins.refreshTextQuery),
    ),
  ),
)
forward('/turnau/refresh-read')
forward('/turnau/refresh-prepare', contentPlugins.postIdInput)
forward('/turnau/refresh-publish', contentPlugins.refreshDecisionInput)
forward('/turnau/refresh-discard', contentPlugins.refreshDecisionInput)

pluginRoutes.get('/shortsmith', async (c) =>
  c.json(
    await contentPlugins.getShortsmith(
      findSite(c),
      query(c, contentPlugins.shortsmithQuery),
    ),
  ),
)
pluginRoutes.get('/shortsmith/video', async (c) =>
  c.json(
    await contentPlugins.getShortsmithVideo(
      findSite(c),
      query(c, contentPlugins.videoQuery),
    ),
  ),
)
pluginRoutes.get('/shortsmith/log', async (c) =>
  c.json(
    await contentPlugins.readLog(
      findSite(c),
      'shortsmith',
      query(c, contentPlugins.logQuery),
    ),
  ),
)
forward('/shortsmith/jobs', contentPlugins.shortsmithJobInput)
forward('/shortsmith/video', contentPlugins.shortsmithVideoInput)
forward('/shortsmith/transcript', contentPlugins.transcriptInput)
forward('/shortsmith/cancel-job', contentPlugins.jobIdInput)

pluginRoutes.get('/database-cleaner', async (c) =>
  c.json(await database.getDatabase(findSite(c))),
)
pluginRoutes.get('/database-cleaner/items', async (c) =>
  c.json(
    await database.getDatabaseItems(
      findSite(c),
      query(c, database.databaseItemsQuery),
    ),
  ),
)
pluginRoutes.get('/database-cleaner/log', async (c) =>
  c.json(await callConnector<object>(findSite(c), 'database-cleaner/log')),
)
pluginRoutes.get('/database-cleaner/job', (c) =>
  c.json(database.getDatabaseJob(findSite(c))),
)
pluginRoutes.post('/database-cleaner/purge', async (c) =>
  c.json(
    database.purgeDatabase(
      findSite(c),
      await body(c, database.databasePurgeInput),
    ),
    202,
  ),
)
pluginRoutes.post('/database-cleaner/action', async (c) =>
  c.json(
    database.changeDatabaseItems(
      findSite(c),
      await body(c, database.databaseActionInput),
    ),
    202,
  ),
)
forward('/database-cleaner/task', database.databaseTaskInput)
forward('/database-cleaner/delete-task', database.databaseTaskIdInput)
forward('/database-cleaner/clear-log')
