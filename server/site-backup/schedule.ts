import { getStatus } from '../connector.ts'
import { readReport } from '../reports.ts'
import type { Site } from '../schema.ts'
import { startBackup } from './job.ts'
import { readBackupSettings } from './settings.ts'
import { isDatabaseOnly, listBackups } from './store.ts'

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
  const last = backups.find(({ name }) => !isDatabaseOnly(name))
  return !last || now - Date.parse(last.createdAt) >= EVERY[schedule]
}

export async function backUpWhenDue(site: Site) {
  // Finds the backups made before the dashboard showed them.
  if (!readReport(site, 'backup')) await listBackups(site)
  if (!(await isBackupDue(site))) return
  // Null: no connector, so a backup is impossible. Other failures end up in the history.
  if ((await getStatus(site).catch(() => undefined)) === null) return
  const { finished } = startBackup(site, { source: 'monitor' })
  lastTry.set(site.id, Date.now())
  await finished
}
