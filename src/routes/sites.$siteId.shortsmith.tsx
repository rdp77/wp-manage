import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { useState } from 'react'
import { Page } from '@/components/page'
import { PluginLogCard } from '@/components/plugin-log-card'
import { PluginVersion } from '@/components/plugin-version'
import { RequiredPluginCard } from '@/components/required-plugin-card'
import { ShortsmithReportView } from '@/components/shortsmith-report'
import type { ShortsmithReport } from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/shortsmith')({
  component: Shortsmith,
})
const siteRoute = getRouteApi('/sites/$siteId')

function Shortsmith() {
  const site = siteRoute.useLoaderData()
  // A new number loads the page again after an update of the plugin.
  const [updates, setUpdates] = useState(0)
  return (
    <Page title="Shortsmith" description={site.name}>
      <PluginVersion
        key={`version-${site.id}`}
        site={site}
        mainFile="shortsmith.php"
        onUpdated={() => setUpdates((n) => n + 1)}
      />
      <RequiredPluginCard<ShortsmithReport>
        key={`${site.id}-${updates}`}
        site={site}
        path="shortsmith"
        plugin="Shortsmith"
        mainFile="shortsmith.php"
        purpose="This page uses the Shortsmith plugin, which writes articles from YouTube Shorts."
        title="Articles"
        description="Written from YouTube Shorts."
        after={({ jobs }) =>
          jobs && <PluginLogCard path={`/sites/${site.id}/shortsmith`} />
        }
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
