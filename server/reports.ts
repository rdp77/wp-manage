import { and, eq, inArray } from 'drizzle-orm'
import type { Overview, Stored } from '../shared/types.ts'
import { db } from './db.ts'
import { reports, type Site } from './schema.ts'

type Kind = (typeof reports.$inferSelect)['kind']

/** Keeps the latest result, so pages can show it before asking the site again. */
export function saveReport<T>(site: Site, kind: Kind, data: T): T {
  const values = { data, checkedAt: new Date() }
  db.insert(reports)
    .values({ siteId: site.id, kind, ...values })
    .onConflictDoUpdate({ target: [reports.siteId, reports.kind], set: values })
    .run()
  return data
}

export function readReport<T>(site: Site, kind: Kind): Stored<T> | undefined {
  const row = db
    .select()
    .from(reports)
    .where(and(eq(reports.siteId, site.id), eq(reports.kind, kind)))
    .get()
  return row && { data: row.data as T, checkedAt: row.checkedAt.toISOString() }
}

export const forgetReports = (site: Site) =>
  db.delete(reports).where(eq(reports.siteId, site.id)).run()

/** The others are large, and pages ask for them themselves. */
const OVERVIEW_KINDS: Kind[] = [
  'status',
  'search-console',
  'seo',
  'security',
  'uptime',
  'backup',
  'certificate',
  'vulnerabilities',
]

/** The latest results of every site, for the main dashboard. */
export function getOverview(): Overview {
  const overview: Record<number, Record<string, Stored<unknown>>> = {}
  for (const { siteId, kind, data, checkedAt } of db
    .select()
    .from(reports)
    .where(inArray(reports.kind, OVERVIEW_KINDS))
    .all()) {
    overview[siteId] ??= {}
    overview[siteId][kind] = { data, checkedAt: checkedAt.toISOString() }
  }
  return overview as Overview
}
