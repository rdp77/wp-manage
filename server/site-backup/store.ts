import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type {
  BackupSettings,
  BackupStatus,
  SiteBackup,
  SiteBackups,
} from '../../shared/types.ts'
import { dataDir } from '../db.ts'
import { errorText } from '../error-text.ts'
import { HttpError } from '../http.ts'
import { readReport, saveReport } from '../reports.ts'
import type { Site } from '../schema.ts'
import type { Progress } from './progress.ts'
import { createS3 } from './s3.ts'
import { readBackupSettings } from './settings.ts'
import { TEMPORARY } from './zpaq.ts'

/**
 * The files themselves are the list of backups. So they are still found after the
 * database of this app is lost, or on another computer.
 */
const NAME =
  /^(\d{4}-\d\d-\d\d)_(\d\d)-(\d\d)-(\d\d)Z(?:_database)?\.tar\.(?:zst|xz|zpaq)(?:\.enc)?$/

const root = process.env.WP_MANAGE_SITE_BACKUP_DIR ?? join(dataDir, 'sites')

/** Such as "example.com" or "example.com-blog". */
function folderName(site: Site) {
  const { host, pathname } = new URL(site.url)
  return (host + pathname).replace(/[^\w.]+/g, '-').replace(/-$/, '')
}

export function localFolder(site: Site) {
  const folder = join(root, folderName(site))
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  return folder
}

const EXTENSIONS = { 3: 'zst', 12: 'zst', 19: 'zst', lzma: 'xz', zpaq: 'zpaq' }

export const newBackupName = (
  level: BackupSettings['level'],
  encrypt: boolean,
  databaseOnly = false,
) =>
  `${new Date().toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-')}Z${databaseOnly ? '_database' : ''}.tar.${EXTENSIONS[level]}${encrypt ? '.enc' : ''}`

/** Has no files, so it cannot put them back. */
export const isDatabaseOnly = (name: string) => name.includes('Z_database.')

export const isEncrypted = (name: string) => name.endsWith('.enc')

/** The program a backup needs, or a level of zstd. */
export function levelOf(name: string): BackupSettings['level'] {
  if (name.includes('.tar.xz')) return 'lzma'
  return name.includes('.tar.zpaq') ? 'zpaq' : 3
}

/** Null for files that are not finished backups. */
function readDate(name: string) {
  const [, day, hours, minutes, seconds] = NAME.exec(name) ?? []
  return day ? `${day}T${hours}:${minutes}:${seconds}Z` : null
}

export function assertBackupName(name: string) {
  if (!NAME.test(name)) throw new HttpError(404, 'Backup not found.')
}

const s3Path = (site: Site, name: string) => `${folderName(site)}/${name}`

function openS3() {
  const { s3 } = readBackupSettings()
  return s3 && createS3(s3)
}

const listLocal = (site: Site) => {
  const folder = localFolder(site)
  return readdirSync(folder)
    .filter((name) => NAME.test(name))
    .map((name) => ({ name, size: statSync(join(folder, name)).size }))
}

const listS3 = async (site: Site) =>
  ((await openS3()?.list(folderName(site))) ?? []).filter(({ name }) =>
    NAME.test(name),
  )

/** The newest first. Local backups are listed even when S3 fails. */
export async function listBackups(site: Site): Promise<SiteBackups> {
  let s3Error: string | null = null
  const remote = await listS3(site).catch((error) => {
    s3Error = errorText(error)
    return []
  })
  const backups = new Map<string, SiteBackup>()
  for (const { name, size } of remote)
    backups.set(name, {
      name,
      size,
      createdAt: readDate(name) ?? '',
      local: false,
      s3: true,
    })
  for (const { name, size } of listLocal(site))
    backups.set(name, {
      name,
      size,
      createdAt: readDate(name) ?? '',
      local: true,
      s3: backups.has(name),
    })
  const sorted = [...backups.values()].sort((a, b) =>
    b.name.localeCompare(a.name),
  )
  // Without the list from S3 the last backup is unknown.
  if (!s3Error) {
    const error = readReport<BackupStatus>(site, 'backup')?.data.error ?? null
    const last =
      sorted.find(({ name }) => !isDatabaseOnly(name))?.createdAt ?? null
    saveReport<BackupStatus>(site, 'backup', { last, error })
  }
  return {
    backups: sorted,
    folder: localFolder(site),
    s3Error,
  }
}

export const uploadBackup = (site: Site, name: string, progress: Progress) =>
  openS3()?.upload(s3Path(site, name), join(localFolder(site), name), progress)

export const removeLocal = (site: Site, name: string) =>
  rmSync(join(localFolder(site), name), { force: true })

export async function removeBackup(site: Site, name: string) {
  assertBackupName(name)
  // First S3, which can fail: then the backup stays in the list.
  await openS3()?.remove(s3Path(site, name))
  removeLocal(site, name)
}

/** Returns a local copy, and whether it is only for now. */
export async function fetchBackup(
  site: Site,
  name: string,
  progress: Progress,
) {
  const file = join(localFolder(site), name)
  if (existsSync(file)) return { file, temporary: false }
  const s3 = openS3()
  if (!s3) throw new HttpError(404, 'Backup not found.')
  const size = (await listS3(site)).find((item) => item.name === name)?.size
  if (size === undefined) throw new HttpError(404, 'Backup not found.')
  progress.step('Downloading from S3', size)
  const copy = `${file}.download`
  try {
    await s3.download(s3Path(site, name), copy, progress)
  } catch (error) {
    rmSync(copy, { force: true })
    throw error
  }
  return { file: copy, temporary: true }
}

/**
 * Deletes the oldest backups above the limit, in each place by itself. Backups of
 * only the database count apart, so they never push out a complete one.
 */
export async function removeOldBackups(site: Site, keep: number) {
  const tooOld = (items: { name: string }[]) => {
    const names = items.map(({ name }) => name).sort()
    return [
      ...names.filter(isDatabaseOnly).slice(0, -keep),
      ...names.filter((name) => !isDatabaseOnly(name)).slice(0, -keep),
    ]
  }
  for (const name of tooOld(listLocal(site))) removeLocal(site, name)
  const s3 = openS3()
  for (const name of tooOld(await listS3(site)))
    await s3?.remove(s3Path(site, name))
}

/** Leftovers of work that was interrupted. */
export function removeUnfinished(site: Site) {
  const folder = localFolder(site)
  for (const name of readdirSync(folder))
    if (/\.(part|plain|sql|download)$/.test(name) || name.startsWith(TEMPORARY))
      rmSync(join(folder, name), { recursive: true })
}
