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
import { useSiteSummaries } from '@/overview'
import { countUpdates } from '@/site-status'
import { BACKUP, useUpdateJob } from '@/updates'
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
  const { job, running, start } = useUpdateJob(refresh)

  const selected = sites.flatMap((site) => {
    const status = summaries[site.id]?.status
    return status &&
      'data' in status &&
      status.data &&
      countUpdates(status.data) > 0 &&
      !excluded.includes(site.id)
      ? { site, status: status.data }
      : []
  })

  const updateSelected = () =>
    run('start', () => start(selected.map(({ site }) => site.id)))

  return (
    <Page
      title="Update banyak situs"
      description="Plugin diupdate dulu, lalu WordPress. Situs diproses satu per satu, dan berhenti kalau ada situs yang error sesudahnya."
      actions={
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={refreshing || running}
            onClick={refresh}
          >
            {refreshing && <Spinner data-icon="inline-start" />}
            {refreshing ? 'Mengecek…' : 'Cek ulang'}
          </Button>
          <ConfirmButton
            disabled={
              running || busy !== null || refreshing || selected.length === 0
            }
            title={`Update ${selected.length} situs?`}
            description={BACKUP}
            confirmLabel={`Update ${selected.length} situs`}
            onConfirm={updateSelected}
          >
            Update {selected.length} situs
          </ConfirmButton>
        </div>
      }
    >
      <div role="status" className="empty:hidden">
        {running && (
          <Alert>
            <Spinner />
            <AlertTitle>Mengupdate…</AlertTitle>
            <AlertDescription>
              Tetap berjalan walau halaman ini ditutup, selama aplikasinya
              menyala.
            </AlertDescription>
          </Alert>
        )}
      </div>
      <ErrorNote>{error}</ErrorNote>
      {sites.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>Belum ada situs</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ItemGroup>
          {sites.map((site) => (
            <SiteUpdateItem
              key={site.id}
              site={site}
              status={summaries[site.id]?.status}
              update={job?.items.find(({ siteId }) => siteId === site.id)}
              checked={selected.some((item) => item.site.id === site.id)}
              disabled={running}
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
