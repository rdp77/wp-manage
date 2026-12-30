import type {
  SearchMetrics,
  SearchReport,
  SearchResult,
} from '../shared/types.ts'
import {
  type Credentials,
  type SearchConsoleRow,
  searchConsole,
  WordPressError,
} from './wordpress.ts'

const DAYS = 28
const DAY = 24 * 60 * 60 * 1000

const isoDate = (time: number) => new Date(time).toISOString().slice(0, 10)

function total(rows: SearchMetrics[]): SearchMetrics {
  const sum = (value: (row: SearchMetrics) => number) =>
    rows.reduce((all, row) => all + value(row), 0)
  const clicks = sum((row) => row.clicks)
  const impressions = sum((row) => row.impressions)
  return {
    clicks,
    impressions,
    ctr: impressions && clicks / impressions,
    // Days with more impressions weigh more, as in Search Console itself.
    position:
      impressions && sum((row) => row.position * row.impressions) / impressions,
  }
}

const withKey = ({ keys, ...metrics }: SearchConsoleRow) => ({
  key: keys?.[0] ?? '',
  ...metrics,
})

async function getReport(
  site: Credentials,
  now: number,
): Promise<SearchReport> {
  // Google needs about three days to complete the numbers of a day.
  const end = now - 3 * DAY
  const dates = Array.from({ length: DAYS * 2 }, (_, index) =>
    isoDate(end - (DAYS * 2 - 1 - index) * DAY),
  )
  const range = { startDate: dates[DAYS], endDate: isoDate(end) }
  const [byDate, queries, pages] = await Promise.all([
    searchConsole(site, {
      startDate: dates[0],
      endDate: range.endDate,
      dimensions: ['date'],
      limit: dates.length,
    }),
    searchConsole(site, { ...range, dimensions: ['query'], limit: 10 }),
    searchConsole(site, { ...range, dimensions: ['page'], limit: 10 }),
  ])
  const known = new Map(byDate.map((row) => [row.keys?.[0], row]))
  const rowsOf = (part: string[]) =>
    part.flatMap((date) => known.get(date) ?? [])
  const recent = dates.slice(DAYS)
  return {
    ...range,
    current: total(rowsOf(recent)),
    previous: total(rowsOf(dates.slice(0, DAYS))),
    // Google leaves out days without impressions.
    days: recent.map((date) => ({
      date,
      clicks: known.get(date)?.clicks ?? 0,
      impressions: known.get(date)?.impressions ?? 0,
    })),
    queries: queries.map(withKey),
    pages: pages.map(withKey),
  }
}

const MISSING = {
  rest_no_route: 'connector',
  wpmc_no_site_kit: 'site-kit',
  wpmc_site_kit_disconnected: 'google-account',
} as const

export async function getSearchReport(
  site: Credentials,
  now = Date.now(),
): Promise<SearchResult> {
  try {
    return { report: await getReport(site, now) }
  } catch (error) {
    if (error instanceof WordPressError && error.code && error.code in MISSING)
      return { missing: MISSING[error.code as keyof typeof MISSING] }
    throw error
  }
}
