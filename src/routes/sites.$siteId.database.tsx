import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { useState } from 'react'
import { api } from '@/api'
import { DatabaseCleanup } from '@/components/database-cleanup'
import { DatabaseItemsCard, FIRST_VIEW } from '@/components/database-items-card'
import { DatabaseLogCard } from '@/components/database-log-card'
import { DatabaseScheduleCard } from '@/components/database-schedule-card'
import { ButtonLink } from '@/components/links'
import { ErrorNote, Page } from '@/components/page'
import { PluginActivity } from '@/components/plugin-state'
import { RequiredPluginCard } from '@/components/required-plugin-card'
import { type DatabaseWork, useDatabaseJob } from '@/database'
import type { DatabaseReport, PluginReport, SiteView } from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/database')({
  component: Database,
})
const siteRoute = getRouteApi('/sites/$siteId')

function Database() {
  const site = siteRoute.useLoaderData()
  return <DatabasePage key={site.id} site={site} />
}

function DatabasePage({ site }: { site: SiteView }) {
  const path = `/sites/${site.id}/database-cleaner`
  // A new number loads the data again after a cleanup.
  const [version, setVersion] = useState(0)
  const [view, setView] = useState(FIRST_VIEW)
  const work = useDatabaseJob(site.id, () => setVersion((n) => n + 1))
  return (
    <Page
      title="Database"
      description={site.name}
      actions={
        <ButtonLink
          href={`${site.url}/wp-admin/admin.php?page=advanced_db_cleaner`}
        >
          Open in wp-admin
        </ButtonLink>
      }
    >
      <JobState work={work} />
      <RequiredPluginCard<DatabaseReport>
        site={site}
        version={version}
        path="database-cleaner"
        plugin="Advanced Database Cleaner"
        mainFile="advanced-db-cleaner.php"
        purpose="This page uses the plugin Advanced Database Cleaner, version 4 or newer."
        installPath="plugin-install.php?s=advanced%20database%20cleaner&tab=search"
        title="Cleanup"
        description="Data that WordPress no longer needs."
        after={(report, onChange) => (
          <>
            <DatabaseItemsCard
              key={`items ${version}`}
              path={path}
              cleanupKinds={report.cleanup
                .filter(({ count }) => count > 0)
                .map(({ kind }) => kind)}
              canSearch={report.isPremium}
              work={work}
              view={view}
              onView={setView}
            />
            <DatabaseScheduleCard
              path={path}
              report={report}
              onSaved={async () =>
                onChange(await api<PluginReport<DatabaseReport>>('GET', path))
              }
            />
            <DatabaseLogCard key={`log ${version}`} path={path} />
          </>
        )}
      >
        {({ cleanup }) => (
          <DatabaseCleanup key={version} cleanup={cleanup} work={work} />
        )}
      </RequiredPluginCard>
    </Page>
  )
}

/** What runs now, or how the last cleanup ended. */
function JobState({ work: { job, running } }: { work: DatabaseWork }) {
  if (!job) return null
  return (
    <>
      <PluginActivity title={running ? `${job.step}…` : null}>
        Goes on when you close this page, as long as the app runs.
      </PluginActivity>
      <p role="status" className="text-sm empty:hidden">
        {job.result && `${job.title}: ${job.result}`}
      </p>
      <ErrorNote>{job.error && `${job.title}: ${job.error}`}</ErrorNote>
    </>
  )
}
