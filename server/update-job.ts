import type { SiteStatus, UpdateItem, UpdateJob } from '../shared/types.ts'
import { recordActivity } from './activity.ts'
import { type Change, runChecked, SiteBrokenError } from './checked-change.ts'
import * as connector from './connector.ts'
import { errorText } from './error-text.ts'
import { findWorkingPages } from './health.ts'
import { saveReport } from './reports.ts'
import type { Site } from './schema.ts'
import { readSetting, writeSetting } from './settings.ts'
import { backUpBeforeUpdate } from './site-backup/before-update.ts'
import { lockSites } from './site-lock.ts'
import { coreUpdate, extensionUpdate } from './updates.ts'
import { checkVulnerabilities } from './vulnerabilities.ts'
import { WordPressError } from './wordpress.ts'

type Options = {
  /** One update, such as "core", "plugin:a/a.php" or "theme:a". Otherwise all of them. */
  only?: string
  /** How long a broken page gets to recover. */
  retryAfter?: number
}

const KEY = 'update_job'
/** The ones that run, and the last result of each site. A site is in one job at most. */
let jobs: UpdateJob[] = []

export const getUpdateJobs = () => jobs

/** Stored, so the page can tell what happened when the app was closed halfway. */
const remember = () => writeSetting(KEY, JSON.stringify(jobs))

/** Ends the jobs that ran when the app was closed. */
export function closeInterruptedJobs() {
  const stored = readSetting(KEY)
  if (!stored) return
  // Older versions of this app stored one job instead of a list.
  jobs = [JSON.parse(stored) as UpdateJob | UpdateJob[]].flat()
  for (const job of jobs) if (!job.finishedAt) closeInterrupted(job)
  remember()
}

function closeInterrupted(job: UpdateJob) {
  for (const item of job.items) {
    if (item.state === 'waiting') item.state = 'skipped'
    if (item.state !== 'running') continue
    const error = `WP Manage was closed during this step: ${item.step ?? 'Preparing'}. Check the site and its versions.`
    Object.assign(item, { state: 'failed', step: null, error })
    recordActivity(item.siteId, { source: 'app', action: 'Update', error })
  }
  job.finishedAt = new Date().toISOString()
}

/** Leaves out the earlier results of these sites. */
const withoutSites = (siteIds: number[]) =>
  jobs
    .map((job) =>
      // A job that runs holds the lock of its sites, and must stay the same object.
      job.finishedAt
        ? {
            ...job,
            items: job.items.filter(({ siteId }) => !siteIds.includes(siteId)),
          }
        : job,
    )
    .filter(({ items }) => items.length > 0)

type Listed = {
  key: string
  action: string
  change: Change
  /** The connector itself. It holds no content, and older ones cannot make backups. */
  self?: boolean
}

/** The connector, plugins, themes and then WordPress, the order of its automatic updates. */
function listUpdates(
  site: Site,
  { core, plugins, themes = [] }: SiteStatus,
): Listed[] {
  return [
    ...plugins
      .filter((plugin) => plugin.newVersion && plugin.canUpdate)
      .map(({ name, file, self }) => ({
        key: `plugin:${file}`,
        action: 'Update plugin',
        change: extensionUpdate(site, { plugin: file }, name),
        self,
      }))
      .sort((a, b) => Number(b.self ?? false) - Number(a.self ?? false)),
    ...themes
      .filter((theme) => theme.newVersion && theme.canUpdate)
      .map(({ name, slug }) => ({
        key: `theme:${slug}`,
        action: 'Update theme',
        change: extensionUpdate(site, { theme: slug }, name),
      })),
    ...(core.newVersion
      ? [{ key: 'core', action: 'Update WordPress', change: coreUpdate(site) }]
      : []),
  ]
}

/** Makes a change, and puts how it went in the history. Returns the error, if any. */
async function runRecorded(
  site: Site,
  { action, change }: Listed,
  pages: string[],
  retryAfter?: number,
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

async function planUpdates(site: Site, only?: string) {
  const status = await connector.getStatus(site)
  if (!status)
    throw new WordPressError('WP Manage Connector is not active on this site.')
  const updates = listUpdates(site, status).filter(
    ({ key }) => !only || key === only,
  )
  if (only && !updates.length)
    throw new WordPressError('This update is not available any more.')
  const pages = await findWorkingPages(site)
  // One update can be the repair of a broken site, so only a full one is refused.
  if (!only && !pages.includes(site.url))
    throw new WordPressError(
      'The home page of this site is broken, so nothing was updated. Repair it first.',
    )
  return { updates, pages }
}

/** Goes on after an update that failed or was undone, but not when the site is broken. */
async function updateSite(
  site: Site,
  item: UpdateItem,
  { only, retryAfter }: Options,
) {
  const step = (name: string) => {
    item.step = name
    remember()
  }
  const { updates, pages } = await planUpdates(site, only)
  const failures: string[] = []
  let undone = false
  let backedUp = false
  for (const update of updates) {
    if (!update.self && !backedUp) {
      step('Backup before the update')
      await backUpBeforeUpdate(site)
      backedUp = true
    }
    step(`Updating ${update.change.name}`)
    const failure = await runRecorded(site, update, pages, retryAfter)
    if (failure === undefined) continue
    if (failure instanceof SiteBrokenError) {
      if (!failure.recovered) throw failure
      undone = true
    }
    // An error about a broken site names the update already.
    failures.push(
      failure instanceof SiteBrokenError
        ? failure.message
        : `${update.change.name}: ${errorText(failure)}`,
    )
  }
  const report = failures.join(' ')
  if (undone) throw new SiteBrokenError(report, true)
  if (report) throw new WordPressError(report)
}

async function runJob(sites: Site[], items: UpdateItem[], options: Options) {
  for (const [index, site] of sites.entries()) {
    const item = items[index]
    item.state = 'running'
    try {
      await updateSite(site, item, options)
      item.state = 'done'
    } catch (error) {
      if (!(error instanceof WordPressError)) console.error(error)
      item.state = 'failed'
      item.error = errorText(error)
      item.brokeSite = error instanceof SiteBrokenError
      // The same plugin could break the next site as well.
      if (item.brokeSite) return
    } finally {
      item.step = null
      remember()
      await connector
        .getStatus(site)
        .then((status) => {
          saveReport(site, 'status', status)
          // Not awaited: another website answers this, and the update is done.
          checkVulnerabilities(site, status).catch((error) =>
            console.warn(`No security check of ${site.url}:`, error.message),
          )
        })
        .catch((error) =>
          console.warn(`No new status of ${site.url}:`, error.message),
        )
    }
  }
}

/**
 * Updates the sites one after the other, without the browser. Other sites can be
 * updated meanwhile. `finished` resolves when the job ends.
 */
export function startUpdates(sites: Site[], options: Options = {}) {
  const siteIds = sites.map(({ id }) => id)
  const release = lockSites(siteIds, 'An update of this site')
  const items = sites.map(
    ({ id }): UpdateItem => ({
      siteId: id,
      state: 'waiting',
      step: null,
      error: null,
    }),
  )
  const job: UpdateJob = { items, finishedAt: null }
  jobs = [...withoutSites(siteIds), job]
  remember()
  const finished = runJob(sites, items, options).finally(() => {
    for (const item of items)
      if (item.state === 'waiting') item.state = 'skipped'
    job.finishedAt = new Date().toISOString()
    remember()
    release()
  })
  return { job, finished }
}
