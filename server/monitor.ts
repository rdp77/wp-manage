import { setTimeout as sleep } from 'node:timers/promises'
import type { Uptime } from '../shared/types.ts'
import { recordActivity } from './activity.ts'
import { updateFromGithub } from './auto-update.ts'
import { checkCertificate } from './certificate.ts'
import { db } from './db.ts'
import { findOutage, isOnline } from './health.ts'
import { beat } from './heartbeat.ts'
import { indexCheck } from './index-status.ts'
import { linkCheck } from './link-check.ts'
import { readReport, saveReport } from './reports.ts'
import { type Site, sites } from './schema.ts'
import { backUpWhenDue } from './site-backup/schedule.ts'
import { endInterruptedSessions } from './site-backup/session.ts'
import { isSiteChanging } from './site-lock.ts'
import { speedCheck } from './speed-check.ts'
import { closeInterruptedJobs } from './update-job.ts'
import { pushHeartbeat } from './uptime-kuma.ts'
import { checkVulnerabilitiesWhenDue } from './vulnerabilities.ts'

const MINUTE = 60_000
const UPTIME_EVERY = 5 * MINUTE
const WEEKLY_CHECKS_EVERY = 60 * MINUTE
const CERTIFICATE_EVERY = 12 * 60 * MINUTE
/** Looks whether a day has passed. */
const VULNERABILITIES_EVERY = 60 * MINUTE
const GITHUB_EVERY = 60 * MINUTE
const BACKUP_EVERY = 15 * MINUTE
const INTERRUPTED_EVERY = 5 * MINUTE
const RETRY_AFTER = 20_000

/** Returns whether the site works, or null when that cannot be judged now. */
export async function checkUptime(site: Site, retryAfter = RETRY_AFTER) {
  const wasChanging = isSiteChanging(site.id)
  let error = await findOutage(site.url)
  if (error) {
    await sleep(retryAfter)
    error = await findOutage(site.url)
  }
  // An update or restore closes the site for a moment, and checks it afterwards.
  if (error && (wasChanging || isSiteChanging(site.id))) return null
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

const endInterrupted = () =>
  endInterruptedSessions().catch((error) =>
    console.error('Could not end interrupted work:', error),
  )

/** Checks all sites again and again while the app runs. */
export function startMonitor() {
  closeInterruptedJobs()
  beat()
  setInterval(beat, MINUTE)
  pushHeartbeat()
  setInterval(pushHeartbeat, MINUTE)
  repeatTogether((site) => checkUptime(site), UPTIME_EVERY)
  repeatTogether(checkCertificate, CERTIFICATE_EVERY)
  repeat(checkVulnerabilitiesWhenDue, VULNERABILITIES_EVERY)
  // Apart from the others: each of these takes minutes for a large site.
  for (const check of [indexCheck, linkCheck, speedCheck])
    repeat(async (site) => {
      if (check.isDue(site)) await check.run(site)
    }, WEEKLY_CHECKS_EVERY)
  endInterrupted().then(() => {
    // The site or this computer can be offline at the first try.
    setInterval(endInterrupted, INTERRUPTED_EVERY)
    repeat(backUpWhenDue, BACKUP_EVERY)
    repeat(updateFromGithub, GITHUB_EVERY)
  })
}
