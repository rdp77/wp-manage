import type { SiteStatus, UpdateItem, UpdateJob } from '../shared/types.ts'
import { recordActivity } from './activity.ts'
import * as connector from './connector.ts'
import { findBrokenPage, findWorkingPages } from './health.ts'
import { HttpError } from './http.ts'
import { saveReport } from './reports.ts'
import type { Site } from './schema.ts'
import { WordPressError } from './wordpress.ts'

const RETRY_AFTER = 10_000

/** The site worked before an update, and does not after it. */
class SiteBrokenError extends WordPressError {}

/** Runs an update, and checks that the pages which worked before still do. */
async function runChecked<T>(
  name: string,
  pages: string[],
  update: () => Promise<T>,
  retryAfter = RETRY_AFTER,
): Promise<T> {
  // A failed update can break the site too, so check before reporting either.
  const [outcome] = await Promise.allSettled([update()])
  const broken = await findBrokenPage(pages, retryAfter)
  if (broken)
    throw new SiteBrokenError(
      `Situs error setelah update ${name}. ${broken.problem} di ${broken.url}. Nonaktifkan atau kembalikan ${name} ke versi lama lewat wp-admin atau panel hosting.`,
    )
  if (outcome.status === 'rejected') throw outcome.reason
  return outcome.value
}

let job: UpdateJob | null = null

export const getUpdateJob = () => job
export const isUpdating = () => job !== null && job.finishedAt === null

function assertIdle() {
  if (isUpdating())
    throw new HttpError(
      409,
      'Update lain masih berjalan. Tunggu sampai selesai.',
    )
}

export async function updatePlugin(site: Site, plugin: string) {
  assertIdle()
  return runChecked(plugin, await findWorkingPages(site), () =>
    connector.updatePlugin(site, plugin),
  )
}

export async function updateCore(site: Site) {
  assertIdle()
  return runChecked('WordPress', await findWorkingPages(site), () =>
    connector.updateCore(site),
  )
}

/** Plugins first and then WordPress, the order of its automatic updates. */
const listUpdates = (site: Site, { core, plugins }: SiteStatus) => [
  ...plugins
    .filter((plugin) => plugin.newVersion && plugin.canUpdate)
    .map(({ name, file }) => ({
      name,
      action: 'Update plugin',
      run: (): Promise<unknown> => connector.updatePlugin(site, file),
    })),
  ...(core.newVersion
    ? [
        {
          name: 'WordPress',
          action: 'Update WordPress',
          run: (): Promise<unknown> => connector.updateCore(site),
        },
      ]
    : []),
]

/** Goes on after an update that failed, but not when the site is broken. */
async function updateSite(site: Site, item: UpdateItem, retryAfter: number) {
  const status = await connector.getStatus(site)
  if (!status)
    throw new WordPressError('WP Manage Connector belum aktif di situs ini.')
  const pages = await findWorkingPages(site)
  if (!pages.includes(site.url))
    throw new WordPressError(
      'Beranda situs ini sedang error, jadi tidak ada yang diupdate. Perbaiki dulu.',
    )

  const failures: string[] = []
  for (const { name, action, run } of listUpdates(site, status)) {
    item.step = name
    try {
      await runChecked(name, pages, run, retryAfter)
      recordActivity(site.id, { source: 'app', action, detail: name })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      recordActivity(site.id, {
        source: 'app',
        action,
        detail: name,
        error: message,
      })
      if (error instanceof SiteBrokenError) throw error
      failures.push(`${name}: ${message}`)
    }
  }
  if (failures.length) throw new WordPressError(failures.join(' '))
}

async function runJob(sites: Site[], items: UpdateItem[], retryAfter: number) {
  for (const [index, site] of sites.entries()) {
    const item = items[index]
    item.state = 'running'
    try {
      await updateSite(site, item, retryAfter)
      item.state = 'done'
    } catch (error) {
      if (!(error instanceof WordPressError)) console.error(error)
      item.state = 'failed'
      item.error = error instanceof Error ? error.message : String(error)
      // The same plugin could break the next site as well.
      if (error instanceof SiteBrokenError) return
    } finally {
      item.step = null
      await connector
        .getStatus(site)
        .then((status) => saveReport(site, 'status', status))
        .catch((error) =>
          console.warn(`No new status of ${site.url}:`, error.message),
        )
    }
  }
}

/** Updates everything on the sites, one after the other, without the browser. */
export function startUpdates(
  sites: Site[],
  retryAfter = RETRY_AFTER,
): UpdateJob {
  assertIdle()
  const items = sites.map(
    ({ id }): UpdateItem => ({
      siteId: id,
      state: 'waiting',
      step: null,
      error: null,
    }),
  )
  const started: UpdateJob = { items, finishedAt: null }
  job = started
  runJob(sites, items, retryAfter).finally(() => {
    for (const item of items)
      if (item.state === 'waiting') item.state = 'skipped'
    started.finishedAt = new Date().toISOString()
  })
  return started
}
