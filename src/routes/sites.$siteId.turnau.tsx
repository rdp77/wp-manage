import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { Page } from '@/components/page'
import { RequiredPluginCard } from '@/components/required-plugin-card'
import { TurnauReportView } from '@/components/turnau-report'
import type { TurnauReport } from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/turnau')({
  component: Turnau,
})
const siteRoute = getRouteApi('/sites/$siteId')

function Turnau() {
  const site = siteRoute.useLoaderData()
  return (
    <Page title="Turnau" description={site.name}>
      <RequiredPluginCard<TurnauReport>
        key={site.id}
        site={site}
        path="turnau"
        plugin="Turnau"
        purpose="This page uses the Turnau plugin, which writes articles from a list of keywords. Install or activate it on the site."
        installPath="plugins.php"
        title="Articles"
        description="Written from a list of keywords."
      >
        {(report, onChange) => (
          <TurnauReportView site={site} report={report} onChange={onChange} />
        )}
      </RequiredPluginCard>
    </Page>
  )
}
