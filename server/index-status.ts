import { eq } from 'drizzle-orm'
import type {
  IndexCheck,
  IndexedPage,
  IndexPoint,
  IndexReport,
  IndexResult,
  IndexStatus,
} from '../shared/types.ts'
import { callConnector, reportOrMissing } from './connector.ts'
import { db } from './db.ts'
import { readReport, saveReport } from './reports.ts'
import { indexHistory, type Site } from './schema.ts'

/** Google allows 2,000 checks a day, and each one takes about a second. */
const BATCH = 5

/** The last complete check. */
export const getIndexReport = (site: Site) =>
  readReport<IndexReport>(site, 'index')?.data ?? null

const fetchPages = (site: Site, offset: number) =>
  reportOrMissing(
    callConnector<IndexReport>(
      site,
      `index-status?offset=${offset}&limit=${BATCH}`,
    ),
    {
      wpmc_no_site_kit: 'site-kit',
      wpmc_site_kit_disconnected: 'google-account',
    },
  )

/** The pages of a check that stopped halfway. The next one goes on from there. */
const unfinished = new Map<number, IndexedPage[]>()
/** When a check failed last, so the quota of Google is not spent on trying again. */
const failedAt = new Map<number, number>()

/** The checks since the app started, by site id. */
const checks = new Map<number, IndexCheck>()

export const getIndexStatus = (site: Site): IndexStatus => ({
  report: getIndexReport(site),
  check: checks.get(site.id) ?? null,
})

/** Checks every page, and replaces the stored report only when all are done. */
export async function checkAllPages(site: Site) {
  if (checks.get(site.id)?.running) return
  const check: IndexCheck = {
    running: true,
    checked: 0,
    total: null,
    missing: null,
    error: null,
  }
  checks.set(site.id, check)
  try {
    const result = await collectPages(site, check)
    if ('missing' in result) {
      check.missing = result.missing
      failedAt.set(site.id, Date.now())
      return
    }
    recordHistory(site, result.report)
    saveReport(site, 'index', result.report)
  } catch (error) {
    failedAt.set(site.id, Date.now())
    check.error = error instanceof Error ? error.message : String(error)
    throw error
  } finally {
    check.running = false
  }
}

async function collectPages(
  site: Site,
  check: IndexCheck,
): Promise<IndexResult> {
  let pages = unfinished.get(site.id) ?? []
  while (true) {
    const result = await fetchPages(site, pages.length)
    if ('missing' in result) return result
    const before = pages.length
    pages = withoutRepeats([...pages, ...result.report.pages])
    unfinished.set(site.id, pages)
    check.checked = pages.length
    check.total = result.report.total
    // No progress: pages disappeared from the site during the check.
    if (pages.length >= check.total || pages.length === before) {
      unfinished.delete(site.id)
      return { report: { total: pages.length, pages } }
    }
  }
}

function recordHistory(site: Site, { total, pages }: IndexReport) {
  if (!pages.length) return
  const values = { indexed: pages.filter((page) => page.indexed).length, total }
  db.insert(indexHistory)
    .values({
      siteId: site.id,
      day: new Date().toISOString().slice(0, 10),
      ...values,
    })
    .onConflictDoUpdate({
      target: [indexHistory.siteId, indexHistory.day],
      set: values,
    })
    .run()
}

export const getIndexHistory = (site: Site): IndexPoint[] =>
  db
    .select({
      day: indexHistory.day,
      indexed: indexHistory.indexed,
      total: indexHistory.total,
    })
    .from(indexHistory)
    .where(eq(indexHistory.siteId, site.id))
    .orderBy(indexHistory.day)
    .all()

const DAY = 24 * 60 * 60 * 1000

/** Once a week, or a day after a failure. */
export function isIndexCheckDue(site: Site) {
  if (Date.now() - (failedAt.get(site.id) ?? 0) < DAY) return false
  const last = getIndexHistory(site).at(-1)
  return !last || Date.now() - Date.parse(last.day) >= 7 * DAY
}

/** A post published during the check moves the others one place. */
const withoutRepeats = (pages: IndexedPage[]) => [
  ...new Map(pages.map((page) => [page.url, page])).values(),
]
