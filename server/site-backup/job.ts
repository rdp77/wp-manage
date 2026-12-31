import { renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Activity, BackupJob, BackupStatus } from '../../shared/types.ts'
import { recordActivity } from '../activity.ts'
import { HttpError } from '../http.ts'
import { readReport, saveReport } from '../reports.ts'
import type { Site } from '../schema.ts'
import { lockSites } from '../site-lock.ts'
import { WordPressError } from '../wordpress.ts'
import { writeBackup } from './create.ts'
import { decryptFile, encryptFile } from './encryption.ts'
import { assertLevelWorks } from './programs.ts'
import { type Progress, progressOf } from './progress.ts'
import { type RestoreParts, restoreSite } from './restore.ts'
import { readBackupSettings } from './settings.ts'
import {
  assertBackupName,
  fetchBackup,
  isDatabaseOnly,
  isEncrypted,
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
let current: Promise<void> = Promise.resolve()

export const getBackupJob = () => job

const isRunning = () => job !== null && job.finishedAt === null

export function cancelBackupJob() {
  if (job?.canCancel) abort.abort()
}

type Options = {
  source?: Activity['source']
  /** The caller holds the lock of the site. */
  isLocked?: boolean
  databaseOnly?: boolean
}

/**
 * Runs in the background. `getBackupJob` tells how it goes, `finished` when it ends.
 * One at a time, also for different sites, because compression needs much memory.
 */
function start(
  site: Site,
  kind: BackupJob['kind'],
  { source = 'app', isLocked = false, databaseOnly = false }: Options,
  run: (progress: Progress) => Promise<string>,
) {
  const backup = databaseOnly ? 'Database backup' : 'Site backup'
  const action = kind === 'backup' ? backup : 'Site restore'
  if (isRunning())
    throw new HttpError(
      409,
      'Another backup or restore is still running. Wait until it is done.',
    )
  const release = isLocked ? () => {} : lockSites([site.id], action, kind)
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
    if (kind === 'backup' && !databaseOnly && !signal.aborted)
      saveStatus(site, started)
    recordActivity(site.id, {
      source,
      action,
      detail,
      error: started.error ?? undefined,
    })
  }
  current = work()
  return { job: started, finished: current }
}

/** For the dashboard. A failure keeps the time of the last good backup. */
function saveStatus(site: Site, { error, finishedAt }: BackupJob) {
  const before = readReport<BackupStatus>(site, 'backup')?.data
  const last = error ? (before?.last ?? null) : finishedAt
  saveReport<BackupStatus>(site, 'backup', { last, error })
}

function describe(error: unknown) {
  if (!(error instanceof WordPressError)) console.error(error)
  const { code, message } = error as NodeJS.ErrnoException
  return code === 'ENOSPC' ? 'The disk of this computer is full.' : message
}

export const startBackup = (site: Site, options: Options = {}) =>
  start(site, 'backup', options, async (progress) => {
    const { level, destination, keep, encrypt, password } = readBackupSettings()
    assertLevelWorks(level)
    const name = newBackupName(level, encrypt, options.databaseOnly)
    const file = join(localFolder(site), name)
    const plain = `${file}.plain`
    const part = `${file}.part`
    try {
      await writeBackup(site, plain, level, progress, options.databaseOnly)
      if (encrypt) await encryptFile(plain, part, password, progress)
      renameSync(encrypt ? part : plain, file)
    } finally {
      rmSync(plain, { force: true })
      rmSync(part, { force: true })
    }
    // When this fails, the local file stays.
    if (destination !== 'local') await sendToS3(site, name, progress)
    if (destination === 's3') removeLocal(site, name)
    await removeOldBackups(site, keep).catch((error) =>
      progress.note(`An old backup could not be deleted. ${error.message}`),
    )
    return name
  })

/** Waits for its turn, makes a backup, and returns how it went. */
export async function backUpInTurn(site: Site, options: Options) {
  // Looks again after each wait: another one that waited may have started first.
  while (isRunning()) await current
  const { job: made, finished } = startBackup(site, options)
  await finished
  return made
}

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
  // Otherwise every file of the site would count as gone, and be deleted.
  if (parts.files && isDatabaseOnly(name))
    throw new HttpError(400, 'This backup holds only the database.')
  return start(site, 'restore', {}, async (progress) => {
    // Before a download from S3, which can take long.
    assertLevelWorks(levelOf(name))
    const { file, temporary } = await fetchBackup(site, name, progress)
    const plain = `${file}.plain`
    try {
      if (isEncrypted(name))
        await decryptFile(file, plain, readBackupSettings().password, progress)
      await restoreSite(site, isEncrypted(name) ? plain : file, parts, progress)
    } finally {
      rmSync(plain, { force: true })
      if (temporary) rmSync(file, { force: true })
    }
    return name
  })
}
