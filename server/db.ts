import { chmodSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import * as schema from './schema.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
export const dataDir = `${root}data`
const file = process.env.DATABASE_PATH ?? `${dataDir}/wp-manage.db`

if (file !== ':memory:')
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
const sqlite = new Database(file)
// The file holds WordPress application passwords.
if (file !== ':memory:') chmodSync(file, 0o600)
sqlite.pragma('journal_mode = WAL')
sqlite.pragma('foreign_keys = ON')

export const db = drizzle(sqlite, { schema })
migrate(db, { migrationsFolder: `${root}drizzle` })
