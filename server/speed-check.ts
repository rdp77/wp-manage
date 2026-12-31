import type { PageSpeed, SpeedReport } from '../shared/types.ts'
import { errorText } from './checked-change.ts'
import { callConnector, reportOrMissing } from './connector.ts'
import { findWorkingPages } from './health.ts'
import { createSiteCheck } from './site-check.ts'

/** Measures the home page and a few others that differ in template, one by one. */
export const speedCheck = createSiteCheck<SpeedReport>(
  'speed',
  async (site, check) => {
    const urls = await findWorkingPages(site)
    if (!urls.length) throw new Error('No page of this site opens now.')
    check.total = urls.length
    const pages: SpeedReport['pages'] = []
    for (const url of urls) {
      const query = new URLSearchParams({ url })
      const result = await reportOrMissing(
        callConnector<PageSpeed>(site, `page-speed?${query}`),
        {
          wpmc_no_site_kit: 'site-kit' as const,
          wpmc_site_kit_disconnected: 'google-account' as const,
        },
      ).catch((error) => ({ error: errorText(error) }))
      if ('missing' in result) return result
      pages.push({
        url,
        ...('report' in result ? { speed: result.report } : result),
      })
      check.checked++
    }
    const failed = pages.flatMap((page) => ('error' in page ? page.error : []))
    // One page that Google cannot measure is a result. None at all is a failure.
    if (failed.length === pages.length) throw new Error(failed[0])
    return { report: { pages } }
  },
)
