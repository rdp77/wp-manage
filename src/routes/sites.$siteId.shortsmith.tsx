import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { Page } from '@/components/page'
import { RequiredPluginCard } from '@/components/required-plugin-card'
import { ShortsmithReportView } from '@/components/shortsmith-report'
import type { ShortsmithReport } from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/shortsmith')({
  component: Shortsmith,
})
const siteRoute = getRouteApi('/sites/$siteId')

function Shortsmith() {
  const site = siteRoute.useLoaderData()
  return (
    <Page title="Shortsmith" description={site.name}>
      <RequiredPluginCard<ShortsmithReport>
        key={site.id}
        site={site}
        path="shortsmith"
        plugin="Shortsmith"
        purpose="This page uses the Shortsmith plugin, which writes articles from YouTube Shorts. Install or activate it on the site."
        installPath="plugins.php"
        title="Articles"
        description="Written from YouTube Shorts."
      >
        {(report, onChange) => (
          <ShortsmithReportView
            site={site}
            report={report}
            onChange={onChange}
          />
        )}
      </RequiredPluginCard>
    </Page>
  )
}
