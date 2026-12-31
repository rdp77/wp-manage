import type {
  CheckResult,
  MissingForGoogle,
  SiteCheck,
} from '../shared/types.ts'
import { errorText } from './error-text.ts'
import { readReport, saveReport } from './reports.ts'
import type { Site } from './schema.ts'

const DAY = 24 * 60 * 60 * 1000
const EVERY = 7 * DAY

type Kind = 'index' | 'links' | 'speed'

/**
 * A check of a whole site that takes minutes. It runs once a week or when the user asks,
 * and replaces the stored report only when it is complete.
 */
export function createSiteCheck<T>(
  kind: Kind,
  collect: (
    site: Site,
    check: SiteCheck,
  ) => Promise<{ report: T } | { missing: MissingForGoogle }>,
) {
  /** The checks since the app started, by site id. */
  const checks = new Map<number, SiteCheck>()
  /** When a check failed last, so it is not tried again and again. */
  const failedAt = new Map<number, number>()

  const report = (site: Site) => readReport<T>(site, kind)

  const status = (site: Site): CheckResult<T> => {
    const stored = report(site)
    return {
      report: stored?.data ?? null,
      checkedAt: stored?.checkedAt ?? null,
      check: checks.get(site.id) ?? null,
    }
  }

  async function run(site: Site) {
    if (checks.get(site.id)?.running) return
    const check: SiteCheck = {
      running: true,
      checked: 0,
      total: null,
      missing: null,
      error: null,
    }
    checks.set(site.id, check)
    try {
      const result = await collect(site, check)
      if ('missing' in result) {
        check.missing = result.missing
        failedAt.set(site.id, Date.now())
        return
      }
      saveReport(site, kind, result.report)
    } catch (error) {
      failedAt.set(site.id, Date.now())
      check.error = errorText(error)
      throw error
    } finally {
      check.running = false
    }
  }

  /** Once a week, or a day after a failure. */
  function isDue(site: Site) {
    if (Date.now() - (failedAt.get(site.id) ?? 0) < DAY) return false
    const last = report(site)
    return !last || Date.now() - Date.parse(last.checkedAt) >= EVERY
  }

  return { report, status, run, isDue }
}
