import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { useState } from 'react'
import { api } from '@/api'
import { Page } from '@/components/page'
import { PluginLogCard } from '@/components/plugin-log-card'
import { PluginVersion } from '@/components/plugin-version'
import { RequiredPluginCard } from '@/components/required-plugin-card'
import { TurnauCalendarCard } from '@/components/turnau-calendar'
import { TurnauRecipesCard } from '@/components/turnau-recipes'
import { TurnauRefreshCard } from '@/components/turnau-refresh'
import { TurnauReportView } from '@/components/turnau-report'
import type { PluginReport, TurnauReport } from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/turnau')({
  component: Turnau,
})
const siteRoute = getRouteApi('/sites/$siteId')

function Turnau() {
  const site = siteRoute.useLoaderData()
  // A new number loads the page again after an update of the plugin.
  const [updates, setUpdates] = useState(0)
  const path = `/sites/${site.id}/turnau`
  return (
    <Page title="Turnau" description={site.name}>
      <PluginVersion
        key={`version-${site.id}`}
        site={site}
        mainFile="turnau.php"
        onUpdated={() => setUpdates((n) => n + 1)}
      />
      <TurnauCalendarCard key={`calendar-${site.id}-${updates}`} site={site} />
      <RequiredPluginCard<TurnauReport>
        key={`${site.id}-${updates}`}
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
              {report.canRefresh && (
                <TurnauRefreshCard
                  site={site}
                  blocked={report.problem !== ''}
                />
              )}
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
