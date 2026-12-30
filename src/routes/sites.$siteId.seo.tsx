import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { api, useApi } from '@/api'
import { IndexStatusCard } from '@/components/index-status-card'
import { ButtonLink } from '@/components/links'
import { Page } from '@/components/page'
import { isMissing, ReportCard } from '@/components/report-card'
import { SeoReportView } from '@/components/seo-report'
import { ConnectorNotice, SetupNotice } from '@/components/setup-notice'
import type {
  Overview,
  PluginReport,
  SeoReport,
  SiteView,
  Stored,
} from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/seo')({
  loader: async ({ params }) =>
    (await api<Overview>('GET', '/overview'))[Number(params.siteId)]?.seo,
  component: Seo,
})
const siteRoute = getRouteApi('/sites/$siteId')

function Seo() {
  const site = siteRoute.useLoaderData()
  const stored = Route.useLoaderData()
  return (
    <Page title="SEO" description={site.name}>
      <IndexStatusCard key={`index-${site.id}`} site={site} />
      <RankMath key={`seo-${site.id}`} site={site} stored={stored} />
    </Page>
  )
}

function RankMath({
  site,
  stored,
}: {
  site: SiteView
  stored?: Stored<PluginReport<SeoReport>>
}) {
  const { result, reload, setData } = useApi<PluginReport<SeoReport>>(
    `/sites/${site.id}/seo`,
    stored,
  )
  if (isMissing(result, 'connector'))
    return <ConnectorNotice feature="data Rank Math" onRetry={reload} />
  if (isMissing(result, 'plugin'))
    return (
      <SetupNotice
        title="Rank Math belum aktif"
        action={
          <ButtonLink
            href={`${site.url}/wp-admin/plugin-install.php?s=rank%20math&tab=search`}
          >
            Pasang Rank Math
          </ButtonLink>
        }
        onRetry={reload}
      >
        Skor dan perbaikan SEO di halaman ini memakai plugin Rank Math.
      </SetupNotice>
    )
  return (
    <ReportCard
      title="Rank Math"
      description="Skor SEO situs dan kontennya."
      result={result}
    >
      {(report) => (
        <SeoReportView site={site} report={report} onChange={setData} />
      )}
    </ReportCard>
  )
}
