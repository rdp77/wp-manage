import { renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Activity, BackupJob } from '../../shared/types.ts'
import { recordActivity } from '../activity.ts'
import type { Site } from '../schema.ts'
import { lockSites } from '../site-lock.ts'
import { WordPressError } from '../wordpress.ts'
import { writeBackup } from './create.ts'
import { assertLevelWorks } from './programs.ts'
import { type Progress, progressOf } from './progress.ts'
import { type RestoreParts, restoreSite } from './restore.ts'
import { readBackupSettings } from './settings.ts'
import {
  assertBackupName,
  fetchBackup,
  levelOf,
  localFolder,
  newBackupName,
  removeLocal,
  removeOldBackups,
  removeUnfinished,
  uploadBackup,
} from './store.ts'

let job: BackupJob | null = null
let abort = new AbortController()

export const getBackupJob = () => job

export const isRestoring = (siteId: number) =>
  job?.kind === 'restore' && job.siteId === siteId && job.finishedAt === null

export function cancelBackupJob() {
  if (job?.canCancel) abort.abort()
}

/** Runs in the background. `getBackupJob` tells how it goes, `finished` when it ends. */
function start(
  site: Site,
  kind: BackupJob['kind'],
  source: Activity['source'],
  run: (progress: Progress) => Promise<string>,
) {
  const action = kind === 'backup' ? 'Site backup' : 'Site restore'
  const release = lockSites(action)
  abort = new AbortController()
  const { signal } = abort
  const started: BackupJob = {
    siteId: site.id,
    kind,
    step: 'Preparing',
    doneBytes: 0,
    totalBytes: 0,
    canCancel: true,
    finishedAt: null,
    error: null,
    notes: [],
  }
  job = started

  async function work() {
    let detail: string | undefined
    try {
      removeUnfinished(site)
      detail = await run(progressOf(started, signal))
    } catch (error) {
      started.error = signal.aborted ? 'Cancelled.' : describe(error)
    } finally {
      started.canCancel = false
      started.finishedAt = new Date().toISOString()
      release()
    }
    recordActivity(site.id, {
      source,
      action,
      detail,
      error: started.error ?? undefined,
    })
  }
  return { job: started, finished: work() }
}

function describe(error: unknown) {
  if (!(error instanceof WordPressError)) console.error(error)
  const { code, message } = error as NodeJS.ErrnoException
  return code === 'ENOSPC' ? 'The disk of this computer is full.' : message
}

export const startBackup = (site: Site, source: Activity['source'] = 'app') =>
  start(site, 'backup', source, async (progress) => {
    const { level, destination, keep } = readBackupSettings()
    assertLevelWorks(level)
    const name = newBackupName(level)
    const file = join(localFolder(site), name)
    try {
      await writeBackup(site, `${file}.part`, level, progress)
      renameSync(`${file}.part`, file)
    } finally {
      rmSync(`${file}.part`, { force: true })
    }
    // When this fails, the local file stays.
    if (destination !== 'local') await sendToS3(site, name, progress)
    if (destination === 's3') removeLocal(site, name)
    await removeOldBackups(site, keep).catch((error) =>
      progress.note(`An old backup could not be deleted. ${error.message}`),
    )
    return name
  })

async function sendToS3(site: Site, name: string, progress: Progress) {
  progress.step('Sending to S3')
  try {
    await uploadBackup(site, name, progress)
  } catch (error) {
    progress.signal.throwIfAborted()
    throw new WordPressError(
      `${describe(error)} The backup is still stored on this computer.`,
    )
  }
}

export function startRestore(site: Site, name: string, parts: RestoreParts) {
  assertBackupName(name)
  return start(site, 'restore', 'app', async (progress) => {
    // Before a download from S3, which can take long.
    assertLevelWorks(levelOf(name))
    const { file, temporary } = await fetchBackup(site, name, progress)
    try {
      await restoreSite(site, file, parts, progress)
    } finally {
      if (temporary) rmSync(file, { force: true })
    }
    return name
  })
}
