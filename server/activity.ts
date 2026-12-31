import { and, desc, eq, lte } from 'drizzle-orm'
import type { MiddlewareHandler } from 'hono'
import type { Activity } from '../shared/types.ts'
import { db } from './db.ts'
import { activities, type Site } from './schema.ts'

type Entry = {
  source: Activity['source']
  action: string
  detail?: string
  error?: string
}

const KEEP = 1000

export function recordActivity(siteId: number, entry: Entry) {
  db.insert(activities)
    .values({ siteId, ...entry })
    .run()
  const tooOld = db
    .select({ id: activities.id })
    .from(activities)
    .where(eq(activities.siteId, siteId))
    .orderBy(desc(activities.id))
    .limit(1)
    .offset(KEEP)
    .get()
  if (tooOld)
    db.delete(activities)
      .where(and(eq(activities.siteId, siteId), lte(activities.id, tooOld.id)))
      .run()
}

export const listActivities = (site: Site, limit: number): Activity[] =>
  db
    .select()
    .from(activities)
    .where(eq(activities.siteId, site.id))
    .orderBy(desc(activities.id))
    .limit(limit)
    .all()
    .map(({ siteId: _, createdAt, ...activity }) => ({
      ...activity,
      createdAt: createdAt.toISOString(),
    }))

type Input = Record<string, unknown>

const TURNAU_BULK: Record<string, string> = {
  queue: 'Queue Turnau keywords',
  unqueue: 'Take Turnau keywords out of the queue',
  delete: 'Delete Turnau keywords',
}

const SHORTSMITH_JOBS: Record<string, string> = {
  run: 'Write Shortsmith article',
  fetch: 'Look for Shortsmith videos',
  complete: 'Write missing Shortsmith languages',
  refresh: 'Update old Shortsmith articles',
}

/** The requests that change a site, by the path after its id. */
const ACTIONS: Record<string, (input: Input) => [string, string?]> = {
  // Without details: this request can hold the password.
  '': () => ['Change connection settings'],
  'upgrade-database': () => ['Upgrade database'],
  'delete-backup': ({ name }) => ['Delete backup', String(name)],
  'restore-plugin': ({ plugin }) => [
    'Restore old plugin version',
    String(plugin),
  ],
  'restore-theme': ({ theme }) => ['Restore old theme version', String(theme)],
  'theme-auto-update': ({ theme, enabled }) => [
    enabled ? 'Turn on automatic updates' : 'Turn off automatic updates',
    `Theme ${theme}`,
  ],
  'plugin-active': ({ plugin, active }) => [
    active ? 'Activate plugin' : 'Deactivate plugin',
    String(plugin),
  ],
  'install-plugin': ({ plugin }) => ['Install plugin', String(plugin)],
  'plugin-auto-update': ({ plugin, enabled }) => [
    enabled ? 'Turn on automatic updates' : 'Turn off automatic updates',
    String(plugin),
  ],
  'atomic-editor': ({ active }) => [
    active ? 'Turn on Atomic Editor' : 'Turn off Atomic Editor',
  ],
  'unlock-ip': ({ ip }) => ['Unlock IP', String(ip)],
  'seo-audit': () => ['Run SEO audit'],
  'seo-fields': ({ postId, title, description, focusKeyword }) => [
    'Save SEO of a post',
    `ID ${postId} | Title: ${title} | Description: ${description} | Keyword: ${focusKeyword}`,
  ],
  'merge-posts': ({ targetId, sourceIds }) => [
    'Merge posts',
    `ID ${sourceIds} into ID ${targetId}`,
  ],
  'restore-post': ({ id }) => ['Restore post', `ID ${id}`],
  'tag-archives': ({ indexed }) => [
    indexed ? 'Open tag pages to Google' : 'Close tag pages to Google',
  ],
  'turnau/keywords': ({ keywords }) => [
    'Add Turnau keywords',
    String(keywords),
  ],
  'turnau/write': ({ id }) => ['Write Turnau article', `Keyword ID ${id}`],
  'turnau/ideas': ({ topic }) => [
    'Suggest Turnau keywords',
    topic ? `Topic: ${topic}` : undefined,
  ],
  'turnau/retry': () => ['Retry all failed Turnau keywords'],
  'turnau/bulk': ({ action, ids }) => [
    TURNAU_BULK[String(action)],
    `Keyword IDs ${ids}`,
  ],
  'turnau/recipe': ({ name }) => ['Save Turnau recipe', String(name)],
  'turnau/delete-recipe': ({ id }) => ['Delete Turnau recipe', `ID ${id}`],
  'turnau/resume': () => ['Resume the Turnau queue'],
  'turnau/clear-log': () => ['Clear the Turnau log'],
  'turnau/refresh-read': () => ['Read Search Console for Turnau'],
  'turnau/refresh-prepare': ({ id }) => [
    'Prepare a new text of a Turnau article',
    `ID ${id}`,
  ],
  'turnau/refresh-publish': ({ id }) => [
    'Publish the new text of a Turnau article',
    `ID ${id}`,
  ],
  'turnau/refresh-discard': ({ id }) => [
    'Discard the new text of a Turnau article',
    `ID ${id}`,
  ],
  'shortsmith/jobs': ({ kind, videoId, test }) => [
    test ? 'Test a Shortsmith article' : SHORTSMITH_JOBS[String(kind)],
    videoId ? `Video ${videoId}` : undefined,
  ],
  'shortsmith/video': ({ action, videoId }) => [
    `Shortsmith: ${String(action).replaceAll('-', ' ')}`,
    `Video ${videoId}`,
  ],
  'shortsmith/transcript': ({ videoId }) => [
    'Save Shortsmith transcript',
    `Video ${videoId}`,
  ],
  'shortsmith/cancel-job': ({ id }) => ['Cancel Shortsmith job', `ID ${id}`],
  // Cleaning is recorded when it ends, by database-cleaner.ts.
  'database-cleaner/task': ({ name }) => [
    'Save database cleanup schedule',
    String(name),
  ],
  'database-cleaner/delete-task': ({ id }) => [
    'Delete database cleanup schedule',
    `ID ${id}`,
  ],
  'database-cleaner/clear-log': () => ['Clear the database cleaner log'],
}

/** Records what the user changes on a site through this app. */
export const recordRequests: MiddlewareHandler = async (c, next) => {
  await next()
  if (c.req.method === 'GET') return
  const [, siteId, path = ''] =
    c.req.path.match(/^\/api\/sites\/(\d+)(?:\/(.+))?$/) ?? []
  const describe = c.req.method !== 'DELETE' && ACTIONS[path]
  // 400: nothing was tried. 404: there is no such site.
  if (!siteId || !describe || [400, 404].includes(c.res.status)) return
  const [action, detail] = describe(await c.req.json())
  const error = c.res.ok
    ? undefined
    : ((await c.res.clone().json()) as { message: string }).message
  recordActivity(Number(siteId), { source: 'app', action, detail, error })
}
