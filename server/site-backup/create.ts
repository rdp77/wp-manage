import { createReadStream, createWriteStream, rmSync, statSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import type { BackupSettings } from '../../shared/types.ts'
import { callConnector } from '../connector.ts'
import type { Site } from '../schema.ts'
import { type Part, requestParts, WordPressError } from '../wordpress.ts'
import {
  createArchive,
  DATABASE,
  FILES,
  FOREIGN_KEYS,
  verifyArchive,
} from './archive.ts'
import { type Progress, withRetries } from './progress.ts'

export type SiteFile = { path: string; size: number; mtime: number }

type Info = {
  url: string
  wordpress: string
  prefix: string
  tables: string[]
}

/** What one request asks for. More names make the request too large for some firewalls. */
const BATCH_FILES = 500
const BATCH_BYTES = 8 * 1024 * 1024

export const getSiteInfo = (site: Site) =>
  callConnector<Info>(site, 'backup/info')

/** Lists all files of WordPress. `skipped` could not be read. */
export async function listFiles(site: Site, signal: AbortSignal) {
  const files: SiteFile[] = []
  const skipped: string[] = []
  let folders = ['']
  while (folders.length) {
    const asked = folders.slice(0, BATCH_FILES)
    const found = await withRetries(
      () =>
        callConnector<{
          files: [string, number, number][]
          folders: string[]
          skipped: string[]
        }>(site, 'backup/list', { folders: asked }),
      signal,
    )
    for (const [path, size, mtime] of found.files)
      files.push({ path, size, mtime })
    skipped.push(...found.skipped)
    folders = [...found.folders, ...folders.slice(BATCH_FILES)]
  }
  return { files, skipped }
}

/** Writes all tables to a file with one SQL statement on each line. */
async function dumpDatabase(
  site: Site,
  tables: string[],
  file: string,
  { signal, step, add }: Progress,
) {
  let foreignKeys = ''
  async function* readTables() {
    for (const [index, table] of tables.entries()) {
      step(`Reading the database, table ${index + 1} of ${tables.length}`)
      let after: string | null = null
      do {
        const body: Record<string, unknown> = { table, after }
        const [{ header, bytes }] = await withRetries(
          () =>
            requestParts<{ next: string | null; foreign: string }>(
              site,
              'backup/table',
              body,
            ),
          signal,
        )
        foreignKeys += header.foreign
        add(bytes.length)
        yield bytes
        after = header.next
      } while (after !== null)
    }
  }
  // Also passes on errors of the disk, such as one that is full.
  await pipeline(readTables, createWriteStream(file, { mode: 0o600 }), {
    signal,
  })
  return foreignKeys
}

type Archive = ReturnType<typeof createArchive>
type FilePart = {
  path: string
  offset: number
  size: number
  gone: boolean
}

/** The files from `start` that fit in one answer. */
function nextBatch(files: SiteFile[], start: number) {
  let bytes = 0
  let end = start
  while (
    end < files.length &&
    end - start < BATCH_FILES &&
    bytes < BATCH_BYTES
  ) {
    bytes += files[end].size
    end++
  }
  return files.slice(start, end)
}

/** Puts the parts of one file in the archive, until the file is complete. */
function createFileWriter(archive: Archive, file: SiteFile) {
  let entry: ReturnType<Archive['open']> | null = null
  let done = 0
  return {
    done: () => done,
    /** Returns whether the file is `complete`, `skipped` because it changed, or needs `more`. */
    async write({ header, bytes }: Part<FilePart>) {
      if (header.path !== file.path)
        throw new WordPressError('The site sent the wrong file.')
      if (header.gone && !entry) return 'skipped'
      entry ??= archive.open(
        FILES + file.path,
        header.size,
        new Date(file.mtime * 1000),
      )
      await entry.write(bytes)
      done += bytes.length
      const complete = done >= entry.size
      if (!complete && bytes.length) return 'more'
      await entry.close()
      return complete ? 'complete' : 'skipped'
    },
  }
}

/** Copies all files into the archive. Returns those that were gone or changed meanwhile. */
async function copyFiles(
  site: Site,
  files: SiteFile[],
  archive: Archive,
  { signal, add }: Progress,
) {
  const skipped: string[] = []
  let index = 0
  let writer = createFileWriter(archive, files[index])
  while (index < files.length) {
    const paths = nextBatch(files, index).map(({ path }) => path)
    const offset = writer.done()
    const parts = await withRetries(
      () => requestParts<FilePart>(site, 'backup/files', { paths, offset }),
      signal,
    )
    if (!parts.length)
      throw new WordPressError('The site did not send the file.')
    for (const part of parts) {
      const state = await writer.write(part)
      add(part.bytes.length)
      if (state === 'more') continue
      if (state === 'skipped') skipped.push(files[index].path)
      index++
      writer = createFileWriter(archive, files[index])
    }
  }
  return skipped
}

async function addFile(archive: Archive, name: string, file: string) {
  const entry = archive.open(name, statSync(file).size)
  for await (const bytes of createReadStream(file)) await entry.write(bytes)
  await entry.close()
}

async function addBytes(archive: Archive, name: string, bytes: Buffer) {
  const entry = archive.open(name, bytes.length)
  await entry.write(bytes)
  await entry.close()
}

/** Makes a backup of a site in `file`, and reads it back to be sure. */
export async function writeBackup(
  site: Site,
  file: string,
  level: BackupSettings['level'],
  progress: Progress,
  databaseOnly = false,
) {
  progress.step('Preparing')
  const info = await getSiteInfo(site)
  if (!databaseOnly) progress.step('Listing files')
  const listed = databaseOnly
    ? { files: [], skipped: [] }
    : await listFiles(site, progress.signal)
  const sql = `${file}.sql`
  try {
    const foreignKeys = await dumpDatabase(site, info.tables, sql, progress)
    progress.step(
      'Downloading and compressing files',
      listed.files.reduce((sum, { size }) => sum + size, 0),
    )
    const archive = createArchive(file, level, progress.signal)
    const skipped = [...listed.skipped]
    try {
      skipped.push(...(await copyFiles(site, listed.files, archive, progress)))
      progress.step('Compressing the database')
      await addFile(archive, DATABASE, sql)
      await addBytes(archive, FOREIGN_KEYS, Buffer.from(foreignKeys))
      progress.step('Finishing the compression')
      await archive.finish({ ...info, skipped })
    } finally {
      await archive.discard()
    }
    if (skipped.length)
      progress.note(
        `${skipped.length} files were left out because they cannot be read or were changing: ${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? ', …' : ''}`,
      )
  } finally {
    rmSync(sql, { force: true })
  }
  progress.step('Checking the result')
  await verifyArchive(file, progress.signal, progress.add)
}
