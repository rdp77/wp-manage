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
  'shortsmith/jobs': ({ kind, videoId }) => [
    kind === 'fetch'
      ? 'Look for Shortsmith videos'
      : 'Write Shortsmith article',
    videoId ? `Video ${videoId}` : undefined,
  ],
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
