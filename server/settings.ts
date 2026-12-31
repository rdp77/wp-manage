import { eq, like } from 'drizzle-orm'
import { db } from './db.ts'
import { settings } from './schema.ts'

export const readSetting = (key: string) =>
  db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? null

export const listSettings = (prefix: string) =>
  db
    .select()
    .from(settings)
    .where(like(settings.key, `${prefix}%`))
    .all()

/** Null removes the setting. */
export function writeSetting(key: string, value: string | null) {
  if (value === null) db.delete(settings).where(eq(settings.key, key)).run()
  else
    db.insert(settings)
      .values({ key, value })
      .onConflictDoUpdate({ target: settings.key, set: { value } })
      .run()
}
