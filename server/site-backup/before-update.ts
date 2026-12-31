import type { Site } from '../schema.ts'
import { WordPressError } from '../wordpress.ts'
import { startBackup, waitForBackupJob } from './job.ts'
import { readBackupSettings } from './settings.ts'
import { isDatabaseOnly, listBackups } from './store.ts'

/** Several updates in a row share one backup. */
const RECENT_MS = 60 * 60 * 1000

/** Shorter, because a mistake here is put back at the cost of what visitors added since. */
const RECENT_DATABASE_MS = 15 * 60 * 1000

/** Always makes a backup of the database, whatever the settings say. Call it with the site locked. */
export async function backUpDatabase(site: Site) {
  const { backups } = await listBackups(site)
  const last = backups[0]
  if (last && Date.now() - Date.parse(last.createdAt) < RECENT_DATABASE_MS)
    return
  await waitForBackupJob()
  const { job, finished } = startBackup(site, {
    isLocked: true,
    databaseOnly: true,
  })
  await finished
  if (job.error)
    throw new WordPressError(
      `Nothing was deleted, because the backup before it failed. ${job.error}`,
    )
}

/** Makes a backup when the settings ask for it. Call it with the site locked. */
export async function backUpBeforeUpdate(site: Site) {
  if (!readBackupSettings().beforeUpdate) return
  const { backups } = await listBackups(site)
  const last = backups.find(({ name }) => !isDatabaseOnly(name))
  if (last && Date.now() - Date.parse(last.createdAt) < RECENT_MS) return
  await waitForBackupJob()
  const { job, finished } = startBackup(site, { isLocked: true })
  await finished
  if (job.error)
    throw new WordPressError(
      `Nothing was updated, because the backup before it failed. ${job.error}`,
    )
}
