import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { api, useAction } from '@/api'
import { ConfirmButton, ErrorNote, Page } from '@/components/page'
import { SiteUpdateItem } from '@/components/site-update-item'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { ItemGroup } from '@/components/ui/item'
import { Spinner } from '@/components/ui/spinner'
import { formatCount } from '@/format'
import { useSiteSummaries } from '@/overview'
import { countUpdates } from '@/site-status'
import { BACKUP, findUpdate, isUpdating, useUpdateJobs } from '@/updates'
import type { Overview, SiteView } from '../../shared/types'

export const Route = createFileRoute('/updates')({
  loader: async () => {
    const [sites, overview] = await Promise.all([
      api<SiteView[]>('GET', '/sites'),
      api<Overview>('GET', '/overview'),
    ])
    return { sites, overview }
  },
  component: AllUpdates,
})

const ONLY_STATUS = ['status'] as const

function AllUpdates() {
  const { sites, overview } = Route.useLoaderData()
  const { summaries, refreshing, refresh } = useSiteSummaries(
    sites,
    overview,
    ONLY_STATUS,
  )
  const [excluded, setExcluded] = useState<number[]>([])
  const { busy, error, run } = useAction()
  const { jobs, running, start } = useUpdateJobs(refresh)

  const selected = sites.flatMap((site) => {
    const status = summaries[site.id]?.status
    return status &&
      'data' in status &&
      status.data &&
      countUpdates(status.data) > 0 &&
      !excluded.includes(site.id) &&
      !isUpdating(jobs, site.id)
      ? { site, status: status.data }
      : []
  })

  const updateSelected = () =>
    run('start', () => start(selected.map(({ site }) => site.id)))

  return (
    <Page
      title="Update several sites"
      description="Plugins are updated first, then themes, then WordPress. The sites are done one by one, and it stops when a site is broken afterwards."
      actions={
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={refreshing || running}
            onClick={refresh}
          >
            {refreshing && <Spinner data-icon="inline-start" />}
            {refreshing ? 'Checking…' : 'Check again'}
          </Button>
          <ConfirmButton
            disabled={busy !== null || refreshing || selected.length === 0}
            title={`Update ${formatCount(selected.length, 'site')}?`}
            description={BACKUP}
            confirmLabel={`Update ${formatCount(selected.length, 'site')}`}
            onConfirm={updateSelected}
          >
            Update {formatCount(selected.length, 'site')}
          </ConfirmButton>
        </div>
      }
    >
      <div role="status" className="empty:hidden">
        {running && (
          <Alert>
            <Spinner />
            <AlertTitle>Updating…</AlertTitle>
            <AlertDescription>
              Goes on when you close this page, as long as the app runs.
            </AlertDescription>
          </Alert>
        )}
      </div>
      <ErrorNote>{error}</ErrorNote>
      {sites.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No sites yet</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ItemGroup>
          {sites.map((site) => (
            <SiteUpdateItem
              key={site.id}
              site={site}
              status={summaries[site.id]?.status}
              update={findUpdate(jobs, site.id)}
              checked={selected.some((item) => item.site.id === site.id)}
              disabled={isUpdating(jobs, site.id)}
              onCheckedChange={(checked) =>
                setExcluded((ids) =>
                  checked
                    ? ids.filter((id) => id !== site.id)
                    : [...ids, site.id],
                )
              }
            />
          ))}
        </ItemGroup>
      )}
    </Page>
  )
}
