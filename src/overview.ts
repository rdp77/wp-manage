import { useCallback, useEffect, useState } from 'react'
import type {
  BackupStatus,
  Certificate,
  KumaMonitor,
  Overview,
  PluginReport,
  SearchResult,
  SecurityReport,
  SeoReport,
  SiteStatus,
  SiteView,
  Uptime,
  VulnerabilityReport,
} from '../shared/types'
import { type Loaded, load } from './api'

const KINDS = ['status', 'search-console', 'seo', 'security'] as const
const FRESH_MS = 10 * 60 * 1000

/** What the main dashboard knows of a site. Undefined means: still loading. */
export type SiteSummary = {
  status?: Loaded<SiteStatus | null>
  'search-console'?: Loaded<SearchResult>
  seo?: Loaded<PluginReport<SeoReport>>
  security?: Loaded<PluginReport<SecurityReport>>
  uptime?: { data: Uptime }
  certificate?: { data: Certificate }
  backup?: { data: BackupStatus }
  /** The monitors of Uptime Kuma, if it is connected. */
  kuma?: KumaMonitor[]
  vulnerabilities?: { data: VulnerabilityReport }
}
type Summaries = Record<number, SiteSummary>

const isFresh = (stored?: { checkedAt: string }) =>
  stored !== undefined && Date.now() - Date.parse(stored.checkedAt) < FRESH_MS

/**
 * Starts with the stored results, and asks the sites only for what is older
 * than a few minutes. Every part loads by itself, so a slow site holds up nothing.
 */
export function useSiteSummaries(
  sites: SiteView[],
  overview: Overview,
  kinds: readonly (typeof KINDS)[number][] = KINDS,
) {
  const [fetched, setFetched] = useState<Summaries>({})
  const [pending, setPending] = useState(0)

  const refresh = useCallback(
    (onlyOld: boolean) => {
      for (const { id } of sites)
        for (const kind of kinds) {
          if (onlyOld && isFresh(overview[id]?.[kind])) continue
          setPending((count) => count + 1)
          load<never>(`/sites/${id}/${kind}`).then((result) => {
            setPending((count) => count - 1)
            setFetched((all) => ({
              ...all,
              [id]: { ...all[id], [kind]: result },
            }))
          })
        }
    },
    [sites, overview, kinds],
  )
  useEffect(() => {
    // A new overview holds these results already.
    setFetched({})
    refresh(true)
  }, [refresh])
  const refreshAll = useCallback(() => refresh(false), [refresh])

  const summaries: Summaries = Object.fromEntries(
    sites.map(({ id }) => [id, { ...overview[id], ...fetched[id] }]),
  )
  return {
    summaries,
    refreshing: pending > 0,
    refresh: refreshAll,
  }
}
