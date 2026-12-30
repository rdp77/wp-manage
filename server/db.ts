import { chmodSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import * as schema from './schema.ts'
import { encrypt } from './secrets.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
export const dataDir = `${root}data`
const file = process.env.DATABASE_PATH ?? `${dataDir}/wp-manage.db`

if (file !== ':memory:')
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
export const sqlite = new Database(file)
// The file holds site data and encrypted passwords.
if (file !== ':memory:') chmodSync(file, 0o600)
sqlite.pragma('journal_mode = WAL')
sqlite.pragma('foreign_keys = ON')

export const db = drizzle(sqlite, { schema })

/** Older versions of this app stored the passwords as plain text. */
function encryptOldPasswords(sqlite: Database.Database) {
  const rows = sqlite
    .prepare<[], { id: number; password: string }>(
      "SELECT id, app_password AS password FROM sites WHERE app_password NOT LIKE 'v1:%'",
    )
    .all()
  if (!rows.length) return
  const update = sqlite.prepare(
    'UPDATE sites SET app_password = ? WHERE id = ?',
  )
  sqlite.transaction(() => {
    for (const { id, password } of rows) update.run(encrypt(password), id)
  })()
  // Rewrites the files, which still hold the old text in unused space.
  sqlite.exec('VACUUM')
  sqlite.pragma('wal_checkpoint(TRUNCATE)')
}

/** Brings a database of an older version of this app up to date. */
export function upgradeDatabase(sqlite: Database.Database) {
  migrate(drizzle(sqlite), { migrationsFolder: `${root}drizzle` })
  encryptOldPasswords(sqlite)
}
upgradeDatabase(sqlite)
