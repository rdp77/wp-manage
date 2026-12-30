import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { cn } from 'cn'
import { GlobeIcon, PlusIcon } from 'lucide-react'
import { api } from '@/api'
import { BackupCard } from '@/components/backup-card'
import { ModelCard } from '@/components/model-card'
import { Page } from '@/components/page'
import { RecentChats } from '@/components/recent-chats'
import { SiteItem } from '@/components/site-item'
import { Stat } from '@/components/stat'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { ItemGroup } from '@/components/ui/item'
import { Spinner } from '@/components/ui/spinner'
import { formatNumber } from '@/format'
import { type SiteSummary, useSiteSummaries } from '@/overview'
import { countUpdates } from '@/site-status'
import type {
  ClaudeSettings,
  Overview,
  RecentChat,
  SiteView,
} from '../../shared/types'

export const Route = createFileRoute('/')({
  loader: async () => {
    const [sites, overview, recent, claude] = await Promise.all([
      api<SiteView[]>('GET', '/sites'),
      api<Overview>('GET', '/overview'),
      api<RecentChat[]>('GET', '/recent-chats'),
      api<ClaudeSettings>('GET', '/claude'),
    ])
    return { sites, overview, recent, claude }
  },
  component: Dashboard,
})

function Dashboard() {
  const { sites, overview, recent, claude } = Route.useLoaderData()
  const router = useRouter()
  const { summaries, refreshing, refresh } = useSiteSummaries(sites, overview)

  const add = (
    <Link to="/sites/new" className={buttonVariants()}>
      <PlusIcon data-icon="inline-start" />
      Tambah situs
    </Link>
  )

  return (
    <Page title="Dashboard" actions={sites.length > 0 && add}>
      {sites.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <GlobeIcon />
            </EmptyMedia>
            <EmptyTitle>Belum ada situs</EmptyTitle>
            <EmptyDescription>
              Tambahkan satu untuk mengatur update dan mengubah isinya lewat
              prompt.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{add}</EmptyContent>
        </Empty>
      ) : (
        <>
          <Totals sites={sites} summaries={summaries} />
          <Card>
            <CardHeader>
              <CardTitle>Situs</CardTitle>
              <CardDescription>
                Klik satu situs untuk membuka dashboard-nya.
              </CardDescription>
              <CardAction className="flex flex-wrap justify-end gap-2">
                <Link
                  to="/updates"
                  className={cn(
                    buttonVariants({ variant: 'outline', size: 'sm' }),
                  )}
                >
                  Update banyak situs
                </Link>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={refreshing}
                  onClick={refresh}
                >
                  {refreshing && <Spinner data-icon="inline-start" />}
                  {refreshing ? 'Memperbarui…' : 'Cek ulang'}
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent>
              <ItemGroup>
                {sites.map((site) => (
                  <SiteItem
                    key={site.id}
                    site={site}
                    summary={summaries[site.id] ?? {}}
                  />
                ))}
              </ItemGroup>
            </CardContent>
          </Card>
        </>
      )}

      <ModelCard settings={claude} onSaved={() => router.invalidate()} />

      <BackupCard onRestored={() => router.invalidate()} />

      <RecentChats chats={recent} />
    </Page>
  )
}

const sum = (values: number[]) => values.reduce((all, value) => all + value, 0)

/** Key numbers of all sites together. */
function Totals({
  sites,
  summaries,
}: {
  sites: SiteView[]
  summaries: Record<number, SiteSummary>
}) {
  const checks = sites.flatMap(({ id }) => summaries[id]?.status ?? [])
  const checking = checks.length < sites.length
  const updates = checks.flatMap((check) =>
    'data' in check && check.data ? countUpdates(check.data) : [],
  )
  const failed = checks.filter((check) => 'error' in check).length

  const searches = sites.flatMap(
    ({ id }) => summaries[id]?.['search-console'] ?? [],
  )
  const searching = searches.length < sites.length
  const clicks = searches.flatMap((result) =>
    'data' in result && 'report' in result.data
      ? result.data.report.current.clicks
      : [],
  )

  const spinner = <Spinner aria-label="Mengecek" />
  const show = (values: number[]) =>
    values.length ? formatNumber(sum(values)) : '-'
  const source = (values: number[]) =>
    `Data ${values.length} dari ${sites.length} situs`
  return (
    <dl
      className="grid grid-cols-2 gap-3 md:grid-cols-4"
      aria-busy={checking || searching}
    >
      <Stat label="Situs" value={sites.length} />
      <Stat
        label="Update tersedia"
        value={checking ? spinner : show(updates)}
        note={checking ? undefined : source(updates)}
      />
      <Stat
        label="Klik Google, 28 hari"
        value={searching ? spinner : show(clicks)}
        note={searching ? undefined : source(clicks)}
      />
      <Stat label="Gagal dicek" value={checking ? spinner : failed} />
    </dl>
  )
}
