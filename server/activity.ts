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
  '': () => ['Mengubah pengaturan koneksi'],
  'update-core': () => ['Update WordPress'],
  'upgrade-database': () => ['Upgrade database'],
  'update-plugin': ({ plugin }) => ['Update plugin', String(plugin)],
  'delete-backup': ({ name }) => ['Menghapus backup', String(name)],
  'restore-plugin': ({ plugin }) => [
    'Mengembalikan versi lama plugin',
    String(plugin),
  ],
  'plugin-active': ({ plugin, active }) => [
    active ? 'Mengaktifkan plugin' : 'Menonaktifkan plugin',
    String(plugin),
  ],
  'plugin-auto-update': ({ plugin, enabled }) => [
    enabled ? 'Menyalakan update otomatis' : 'Mematikan update otomatis',
    String(plugin),
  ],
  'atomic-editor': ({ active }) => [
    active ? 'Mengaktifkan Atomic Editor' : 'Menonaktifkan Atomic Editor',
  ],
  'unlock-ip': ({ ip }) => ['Membuka kunci IP', String(ip)],
  'seo-audit': () => ['Menjalankan audit SEO'],
  'seo-fields': ({ postId, title, description, focusKeyword }) => [
    'Menyimpan SEO konten',
    `ID ${postId} | Judul: ${title} | Deskripsi: ${description} | Kata kunci: ${focusKeyword}`,
  ],
  'merge-posts': ({ targetId, sourceIds }) => [
    'Menggabungkan artikel',
    `ID ${sourceIds} ke ID ${targetId}`,
  ],
  'restore-post': ({ id }) => ['Mengembalikan artikel', `ID ${id}`],
  'tag-archives': ({ indexed }) => [
    indexed
      ? 'Membuka halaman tag untuk Google'
      : 'Menutup halaman tag dari Google',
  ],
  'turnau/keywords': ({ keywords }) => [
    'Menambah kata kunci Turnau',
    String(keywords),
  ],
  'turnau/write': ({ id }) => ['Menulis artikel Turnau', `Kata kunci ID ${id}`],
  'shortsmith/jobs': ({ kind, videoId }) => [
    kind === 'fetch'
      ? 'Mencari video Shortsmith'
      : 'Menulis artikel Shortsmith',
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
