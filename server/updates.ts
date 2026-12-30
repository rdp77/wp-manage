import type { SiteStatus, UpdateItem, UpdateJob } from '../shared/types.ts'
import { recordActivity } from './activity.ts'
import * as connector from './connector.ts'
import { findBrokenPage, findWorkingPages } from './health.ts'
import { saveReport } from './reports.ts'
import { prepareRollback, restorePreviousVersion } from './rollback.ts'
import type { Site } from './schema.ts'
import { assertSitesFree, lockSites } from './site-lock.ts'
import { WordPressError } from './wordpress.ts'

const RETRY_AFTER = 10_000

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

/** The site worked before a change, and not after it. */
class SiteBrokenError extends WordPressError {
  /** Whether the site works again, because the change was undone. */
  readonly recovered: boolean
  constructor(message: string, recovered = false) {
    super(message)
    this.recovered = recovered
  }
}

type Change<T = unknown> = {
  name: string
  run: () => Promise<T>
  /** Returns how to undo the change, or null when that is impossible. */
  prepare?: () => Promise<(() => Promise<unknown>) | null>
}

/** Makes a change, and undoes it when pages that worked before are broken. */
async function runChecked<T>(
  { name, run, prepare }: Change<T>,
  pages: string[],
  retryAfter = RETRY_AFTER,
): Promise<T> {
  const undo = (await prepare?.()) ?? null
  // A failed update can break the site too, so check before reporting either.
  const [outcome] = await Promise.allSettled([run()])
  const broken = await findBrokenPage(pages, retryAfter)
  if (broken) {
    const what = `${name} broke the site (${broken.problem} at ${broken.url}).`
    throw await recover(what, undo, pages, retryAfter)
  }
  if (outcome.status === 'rejected') throw outcome.reason
  return outcome.value
}

/** Undoes the change, and says how that went. */
async function recover(
  what: string,
  undo: (() => Promise<unknown>) | null,
  pages: string[],
  retryAfter: number,
) {
  const manually =
    'Repair it in wp-admin, the hosting panel, or with a backup of your site.'
  if (!undo) return new SiteBrokenError(`${what} ${manually}`)
  try {
    await undo()
  } catch (error) {
    return new SiteBrokenError(
      `${what} The old version could not be put back: ${errorText(error)} ${manually}`,
    )
  }
  if (await findBrokenPage(pages, retryAfter))
    return new SiteBrokenError(
      `${what} The old version is back, but the site is still broken. ${manually}`,
    )
  return new SiteBrokenError(
    `${what} The old version is back and the site works again. Automatic updates of this plugin are now off.`,
    true,
  )
}

let job: UpdateJob | null = null

export const getUpdateJob = () => job

/** The folder of a plugin, for when its name is not at hand. */
const slug = (plugin: string) => plugin.split('/')[0]

const pluginUpdate = (
  site: Site,
  plugin: string,
  name = slug(plugin),
): Change => ({
  name,
  prepare: () => prepareRollback(site, plugin),
  run: () => connector.updatePlugin(site, plugin),
})

export async function updatePlugin(site: Site, plugin: string) {
  assertSitesFree()
  return runChecked(pluginUpdate(site, plugin), await findWorkingPages(site))
}

export async function updateCore(site: Site) {
  assertSitesFree()
  const run = () => connector.updateCore(site)
  return runChecked({ name: 'WordPress', run }, await findWorkingPages(site))
}

export async function restorePlugin(site: Site, plugin: string) {
  assertSitesFree()
  const run = () => restorePreviousVersion(site, plugin)
  return runChecked(
    { name: `Old version of ${slug(plugin)}`, run },
    await findWorkingPages(site),
  )
}

/** Plugins first and then WordPress, the order of its automatic updates. */
const listUpdates = (site: Site, { core, plugins }: SiteStatus) => [
  ...plugins
    .filter((plugin) => plugin.newVersion && plugin.canUpdate)
    .map(({ name, file }) => ({
      action: 'Update plugin',
      change: pluginUpdate(site, file, name),
    })),
  ...(core.newVersion
    ? [
        {
          action: 'Update WordPress',
          change: {
            name: 'WordPress',
            run: () => connector.updateCore(site),
          } satisfies Change,
        },
      ]
    : []),
]

/** Makes a change, and puts how it went in the history. Returns the error, if any. */
async function runRecorded(
  site: Site,
  { action, change }: { action: string; change: Change },
  pages: string[],
  retryAfter: number,
) {
  const [outcome] = await Promise.allSettled([
    runChecked(change, pages, retryAfter),
  ])
  const failure: unknown =
    outcome.status === 'rejected' ? outcome.reason : undefined
  recordActivity(site.id, {
    source: 'app',
    action,
    detail: change.name,
    error: failure === undefined ? undefined : errorText(failure),
  })
  return failure
}

/** Goes on after an update that failed or was undone, but not when the site is broken. */
async function updateSite(site: Site, item: UpdateItem, retryAfter: number) {
  const status = await connector.getStatus(site)
  if (!status)
    throw new WordPressError('WP Manage Connector is not active on this site.')
  const pages = await findWorkingPages(site)
  if (!pages.includes(site.url))
    throw new WordPressError(
      'The home page of this site is broken, so nothing was updated. Repair it first.',
    )

  const failures: string[] = []
  let undone = false
  for (const { action, change } of listUpdates(site, status)) {
    item.step = change.name
    const failure = await runRecorded(
      site,
      { action, change },
      pages,
      retryAfter,
    )
    if (failure === undefined) continue
    if (failure instanceof SiteBrokenError) {
      if (!failure.recovered) throw failure
      undone = true
    }
    failures.push(`${change.name}: ${errorText(failure)}`)
  }
  const report = failures.join(' ')
  if (undone) throw new SiteBrokenError(report, true)
  if (report) throw new WordPressError(report)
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
      item.error = errorText(error)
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
  const release = lockSites('Update')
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
    release()
  })
  return started
}
