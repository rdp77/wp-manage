import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { Page } from '@/components/page'
import { RequiredPluginCard } from '@/components/required-plugin-card'
import { TurnauCalendarCard } from '@/components/turnau-calendar'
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
      <TurnauCalendarCard key={`calendar-${site.id}`} site={site} />
      <RequiredPluginCard<TurnauReport>
        key={site.id}
        site={site}
        path="turnau"
        plugin="Turnau"
        mainFile="turnau.php"
        purpose="This page uses the Turnau plugin, which writes articles from a list of keywords."
        installPath="plugin-install.php"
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
