import type { Site } from '../schema.ts'
import { startBackup } from './job.ts'
import { readBackupSettings } from './settings.ts'
import { listBackups } from './store.ts'

const HOUR = 60 * 60 * 1000
const EVERY = { daily: 24 * HOUR, weekly: 7 * 24 * HOUR }
/** After a failure, so a broken site does not fill the history. */
const RETRY_AFTER = 6 * HOUR

const lastTry = new Map<number, number>()

async function isBackupDue(site: Site, now = Date.now()) {
  const { schedule } = readBackupSettings()
  if (schedule === 'off') return false
  if (now - (lastTry.get(site.id) ?? 0) < RETRY_AFTER) return false
  const { backups, s3Error } = await listBackups(site)
  // Without the list from S3 the last backup is unknown.
  if (s3Error) throw new Error(s3Error)
  const last = backups[0]
  return !last || now - Date.parse(last.createdAt) >= EVERY[schedule]
}

export async function backUpWhenDue(site: Site) {
  if (!(await isBackupDue(site))) return
  const { finished } = startBackup(site, 'monitor')
  lastTry.set(site.id, Date.now())
  await finished
}
