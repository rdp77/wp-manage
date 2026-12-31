import { eq } from 'drizzle-orm'
import type {
  IndexedPage,
  IndexPoint,
  IndexReport,
  IndexResult,
  SiteCheck,
} from '../shared/types.ts'
import { callConnector, reportOrMissing } from './connector.ts'
import { db } from './db.ts'
import { indexHistory, type Site } from './schema.ts'
import { createSiteCheck } from './site-check.ts'

/** Google allows 2,000 checks a day, and each one takes about a second. */
const BATCH = 5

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
/** Checks every page. */
export const indexCheck = createSiteCheck<IndexReport>(
  'index',
  async (site, check) => {
    const result = await collectPages(site, check)
    if ('report' in result) recordHistory(site, result.report)
    return result
  },
)

async function collectPages(
  site: Site,
  check: SiteCheck,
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

/** A post published during the check moves the others one place. */
const withoutRepeats = (pages: IndexedPage[]) => [
  ...new Map(pages.map((page) => [page.url, page])).values(),
]
