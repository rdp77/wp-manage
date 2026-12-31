import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { api } from '@/api'
import { IndexStatusCard } from '@/components/index-status-card'
import { LinkCheckCard } from '@/components/link-check-card'
import { Page } from '@/components/page'
import { RequiredPluginCard } from '@/components/required-plugin-card'
import { SeoReportView } from '@/components/seo-report'
import { SpeedCheckCard } from '@/components/speed-check-card'
import type { Overview, SeoReport } from '../../shared/types'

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
      <RequiredPluginCard<SeoReport>
        key={`seo-${site.id}`}
        site={site}
        path="seo"
        stored={stored}
        plugin="Rank Math"
        mainFile="rank-math.php"
        purpose="The SEO scores and fixes on this page use the Rank Math plugin."
        installPath="plugin-install.php?s=rank%20math&tab=search"
        description="SEO scores of the site and its content."
      >
        {(report, onChange) => (
          <SeoReportView site={site} report={report} onChange={onChange} />
        )}
      </RequiredPluginCard>
      <SpeedCheckCard key={`speed-${site.id}`} site={site} />
      <LinkCheckCard key={`links-${site.id}`} site={site} />
    </Page>
  )
}
