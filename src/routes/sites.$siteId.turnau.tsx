import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { api } from '@/api'
import { Page } from '@/components/page'
import { PluginLogCard } from '@/components/plugin-log-card'
import { RequiredPluginCard } from '@/components/required-plugin-card'
import { TurnauCalendarCard } from '@/components/turnau-calendar'
import { TurnauRecipesCard } from '@/components/turnau-recipes'
import { TurnauReportView } from '@/components/turnau-report'
import type { PluginReport, TurnauReport } from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/turnau')({
  component: Turnau,
})
const siteRoute = getRouteApi('/sites/$siteId')

function Turnau() {
  const site = siteRoute.useLoaderData()
  const path = `/sites/${site.id}/turnau`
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
        title="Articles"
        description="Written from a list of keywords."
        after={(report, onChange) =>
          report.recipes && (
            <>
              <TurnauRecipesCard
                path={path}
                recipes={report.recipes}
                onSaved={async () => {
                  const result = await api<PluginReport<TurnauReport>>(
                    'GET',
                    path,
                  )
                  // Only the recipes: the list may show another page.
                  if ('report' in result)
                    onChange({
                      report: { ...report, recipes: result.report.recipes },
                    })
                }}
              />
              <PluginLogCard path={path} canClear />
            </>
          )
        }
      >
        {(report, onChange) => (
          <TurnauReportView site={site} report={report} onChange={onChange} />
        )}
      </RequiredPluginCard>
    </Page>
  )
}
