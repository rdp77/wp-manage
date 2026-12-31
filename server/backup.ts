import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { getTableName } from 'drizzle-orm'
import type { RestoreResult } from '../shared/types.ts'
import { dataDir, db, sqlite, upgradeDatabase } from './db.ts'
import { HttpError } from './http.ts'
import {
  activities,
  chats,
  indexHistory,
  messages,
  reports,
  settings,
  sites,
} from './schema.ts'

// Parents before the tables that refer to them.
export const TABLES = [
  sites,
  chats,
  messages,
  settings,
  reports,
  indexHistory,
  activities,
].map(getTableName)

/** Runs `use` with the path of a file that is deleted afterwards. */
function withTemporaryFile<T>(use: (file: string) => T): T {
  const folder = mkdtempSync(join(tmpdir(), 'wp-manage-'))
  try {
    return use(join(folder, 'wp-manage.db'))
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

function copyDatabase(file: string) {
  sqlite.prepare('VACUUM INTO ?').run(file)
  chmodSync(file, 0o600)
}

/** All data of this app as one SQLite file. */
export const createBackup = () =>
  withTemporaryFile((file) => {
    copyDatabase(file)
    return new Uint8Array(readFileSync(file))
  })

const latestMigration = (database: Database.Database) =>
  database
    .prepare<[], number>('SELECT max(created_at) FROM __drizzle_migrations')
    .pluck()
    .get() ?? 0

/** Refuses what is not a sound database of this app, and upgrades an older one. */
function prepareCopy(file: string) {
  const copy = new Database(file)
  try {
    const check = copy.pragma('integrity_check', { simple: true })
    if (check !== 'ok') throw new Error(String(check))
    if (latestMigration(copy) > latestMigration(sqlite))
      throw new HttpError(
        400,
        'This backup is from a newer version of WP Manage. Update the app first.',
      )
    upgradeDatabase(copy)
    if ((copy.pragma('foreign_key_check') as unknown[]).length)
      throw new Error('Broken references')
  } catch (error) {
    if (error instanceof HttpError) throw error
    console.warn('Backup refused:', error)
    throw new HttpError(
      400,
      'This file is not a WP Manage backup, or it is damaged. Your present data did not change.',
    )
  } finally {
    copy.close()
  }
}

/** Replaces all rows at once, so a failure leaves the old data in place. */
function replaceData(file: string) {
  sqlite.prepare('ATTACH ? AS backup').run(file)
  try {
    sqlite.transaction(() => {
      for (const table of TABLES.toReversed())
        sqlite.exec(`DELETE FROM main.${table}`)
      for (const table of TABLES)
        sqlite.exec(`INSERT INTO main.${table} SELECT * FROM backup.${table}`)
    })()
  } finally {
    sqlite.exec('DETACH backup')
  }
}

const KEEP = 5
/** Earlier versions of this app used the Indonesian name. */
const SAVED = /^(?:before|sebelum)-restore-(.+)\.db$/

function saveCurrent() {
  const folder = process.env.WP_MANAGE_BACKUP_DIR ?? join(dataDir, 'backups')
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const time = new Date().toISOString().replace(/\W/g, '-')
  const file = join(folder, `before-restore-${time}.db`)
  copyDatabase(file)
  const saved = readdirSync(folder)
    .filter((name) => SAVED.test(name))
    // The names hold the time, so they sort from old to new.
    .sort((a, b) =>
      a.replace(SAVED, '$1').localeCompare(b.replace(SAVED, '$1')),
    )
  for (const name of saved.slice(0, -KEEP)) rmSync(join(folder, name))
  return file
}

export const restoreBackup = (bytes: Uint8Array): RestoreResult =>
  withTemporaryFile((file) => {
    writeFileSync(file, bytes, { mode: 0o600 })
    prepareCopy(file)
    const previous = saveCurrent()
    replaceData(file)
    const restored = db.select().from(sites).all()
    return {
      sites: restored.length,
      lockedSites: restored
        .filter((site) => !site.appPassword)
        .map((site) => site.name),
      previous,
    }
  })
