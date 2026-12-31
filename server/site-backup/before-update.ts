import type { Site } from '../schema.ts'
import { WordPressError } from '../wordpress.ts'
import { startBackup, waitForBackupJob } from './job.ts'
import { readBackupSettings } from './settings.ts'
import { listBackups } from './store.ts'

/** Several updates in a row share one backup. */
const RECENT_MS = 60 * 60 * 1000

/** Makes a backup when the settings ask for it. Call it with the site locked. */
export async function backUpBeforeUpdate(site: Site) {
  if (!readBackupSettings().beforeUpdate) return
  const { backups } = await listBackups(site)
  const last = backups[0]
  if (last && Date.now() - Date.parse(last.createdAt) < RECENT_MS) return
  await waitForBackupJob()
  const { job, finished } = startBackup(site, { isLocked: true })
  await finished
  if (job.error)
    throw new WordPressError(
      `Nothing was updated, because the backup before it failed. ${job.error}`,
    )
}
