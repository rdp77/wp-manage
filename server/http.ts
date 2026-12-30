import { eq } from 'drizzle-orm'
import type { Context } from 'hono'
import type { z } from 'zod'
import { db } from './db.ts'
import { type Site, sites } from './schema.ts'

export class HttpError extends Error {
  readonly status: 400 | 403 | 404 | 409
  constructor(status: 400 | 403 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

export const body = async <T extends z.ZodType>(c: Context, schema: T) =>
  schema.parse(await c.req.json().catch(() => null))

export function findSite(c: Context): Site {
  const id = Number(c.req.param('siteId'))
  const site = db.select().from(sites).where(eq(sites.id, id)).get()
  if (!site) throw new HttpError(404, 'Situs tidak ditemukan.')
  return site
}
