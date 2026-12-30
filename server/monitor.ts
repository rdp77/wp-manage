import { setTimeout as sleep } from 'node:timers/promises'
import type { Uptime } from '../shared/types.ts'
import { recordActivity } from './activity.ts'
import { db } from './db.ts'
import { findOutage } from './health.ts'
import { checkAllPages, isIndexCheckDue } from './index-status.ts'
import { readReport, saveReport } from './reports.ts'
import { type Site, sites } from './schema.ts'
import { undoInterruptedRestore } from './site-backup/restore.ts'
import { backUpWhenDue } from './site-backup/schedule.ts'

const MINUTE = 60_000
const UPTIME_EVERY = 5 * MINUTE
const INDEX_EVERY = 60 * MINUTE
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
    const action = error ? 'Situs mati' : 'Situs hidup lagi'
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

async function repeat(check: (site: Site) => Promise<unknown>, every: number) {
  while (true) {
    // One failing site must not stop the checks of the others.
    for (const site of db.select().from(sites).all())
      await check(site).catch((error) =>
        console.warn(`Could not check ${site.url}:`, error.message),
      )
    await sleep(every)
  }
}

/** Checks all sites again and again while the app runs. */
export function startMonitor() {
  repeat((site) => checkUptime(site), UPTIME_EVERY)
  // Apart from the others: this takes minutes for a large site.
  repeat(checkIndex, INDEX_EVERY)
  undoInterruptedRestore()
    .catch((error) => console.error('Could not undo the restore:', error))
    .finally(() => repeat(backUpWhenDue, BACKUP_EVERY))
}
