import { setTimeout as sleep } from 'node:timers/promises'
import type { Uptime } from '../shared/types.ts'
import { recordActivity } from './activity.ts'
import { checkCertificate } from './certificate.ts'
import { db } from './db.ts'
import { findOutage } from './health.ts'
import { checkAllPages, isIndexCheckDue } from './index-status.ts'
import { readReport, saveReport } from './reports.ts'
import { type Site, sites } from './schema.ts'
import { undoInterruptedRestores } from './site-backup/restore.ts'
import { backUpWhenDue } from './site-backup/schedule.ts'
import { closeInterruptedJob } from './update-job.ts'

const MINUTE = 60_000
const UPTIME_EVERY = 5 * MINUTE
const INDEX_EVERY = 60 * MINUTE
const CERTIFICATE_EVERY = 12 * 60 * MINUTE
const BACKUP_EVERY = 15 * MINUTE
const RETRY_AFTER = 20_000

const isOnline = () =>
  fetch('https://www.gstatic.com/generate_204', {
    signal: AbortSignal.timeout(10_000),
  }).then(
    () => true,
    () => false,
  )

/** Returns whether the site works, or null when this computer is offline. */
export async function checkUptime(site: Site, retryAfter = RETRY_AFTER) {
  let error = await findOutage(site.url)
  if (error) {
    await sleep(retryAfter)
    error = await findOutage(site.url)
  }
  if (error && !(await isOnline())) return null

  const before = readReport<Uptime>(site, 'uptime')?.data
  const changed = Boolean(before?.error) !== Boolean(error)
  const since = before && !changed ? before.since : new Date().toISOString()
  saveReport<Uptime>(site, 'uptime', { error, since })
  if (changed) {
    const action = error ? 'Site down' : 'Site back up'
    recordActivity(site.id, {
      source: 'monitor',
      action,
      detail: error ?? undefined,
    })
  }
  return !error
}

async function checkIndex(site: Site) {
  if (isIndexCheckDue(site)) await checkAllPages(site)
}

type Check = (site: Site) => Promise<unknown>

/** One failing site must not stop the checks of the others. */
const tryCheck = (check: Check, site: Site) =>
  check(site).catch((error) =>
    console.warn(`Could not check ${site.url}:`, error.message),
  )

const allSites = () => db.select().from(sites).all()

async function repeat(check: Check, every: number) {
  while (true) {
    for (const site of allSites()) await tryCheck(check, site)
    await sleep(every)
  }
}

/** For short checks: a site that is slow or down holds up no other. */
async function repeatTogether(check: Check, every: number) {
  while (true) {
    await Promise.all(allSites().map((site) => tryCheck(check, site)))
    await sleep(every)
  }
}

/** Checks all sites again and again while the app runs. */
export function startMonitor() {
  closeInterruptedJob()
  repeatTogether((site) => checkUptime(site), UPTIME_EVERY)
  repeatTogether(checkCertificate, CERTIFICATE_EVERY)
  // Apart from the others: this takes minutes for a large site.
  repeat(checkIndex, INDEX_EVERY)
  undoInterruptedRestores()
    .catch((error) => console.error('Could not undo a restore:', error))
    .finally(() => repeat(backUpWhenDue, BACKUP_EVERY))
}
