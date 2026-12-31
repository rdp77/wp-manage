import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { cn } from 'cn'
import { ClockIcon, GlobeIcon, PlusIcon } from 'lucide-react'
import { api, useApi } from '@/api'
import { BackupCard } from '@/components/backup-card'
import { GithubSettingsCard } from '@/components/github-settings-card'
import { KumaSettingsCard } from '@/components/kuma-settings-card'
import { ModelCard } from '@/components/model-card'
import { ErrorNote, Page } from '@/components/page'
import { RecentChats } from '@/components/recent-chats'
import { SiteItem } from '@/components/site-item'
import { Stat } from '@/components/stat'
import { SupportedPluginsCard } from '@/components/supported-plugins-card'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
import { formatCount, formatNumber, formatTime } from '@/format'
import { type SiteSummary, useSiteSummaries } from '@/overview'
import { countUpdates } from '@/site-status'
import type {
  ClaudeSettings,
  Closed,
  GithubView,
  KumaView,
  Overview,
  RecentChat,
  SiteView,
} from '../../shared/types'

export const Route = createFileRoute('/')({
  loader: async () => {
    const [sites, overview, recent, claude, closed] = await Promise.all([
      api<SiteView[]>('GET', '/sites'),
      api<Overview>('GET', '/overview'),
      api<RecentChat[]>('GET', '/recent-chats'),
      api<ClaudeSettings>('GET', '/claude'),
      api<Closed | null>('GET', '/closed'),
    ])
    return { sites, overview, recent, claude, closed }
  },
  component: Dashboard,
})

function Dashboard() {
  const { sites, overview, recent, claude, closed } = Route.useLoaderData()
  const router = useRouter()
  const { summaries, refreshing, refresh } = useSiteSummaries(sites, overview)
  const { result, setData: setKuma } = useApi<KumaView>('/uptime-kuma')
  const { result: githubResult, setData: setGithub } =
    useApi<GithubView>('/github')
  const kuma = result && 'data' in result ? result.data : null
  const kumaError = result && 'error' in result ? result.error : kuma?.error

  const refreshAll = () => {
    refresh()
    // The page keeps the last data when this fails.
    api<KumaView>('GET', '/uptime-kuma').then(setKuma, () => {})
  }

  const add = (
    <Link to="/sites/new" className={buttonVariants()}>
      <PlusIcon data-icon="inline-start" />
      Add site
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
            <EmptyTitle>No sites yet</EmptyTitle>
            <EmptyDescription>
              Add one to manage its updates and change its content with prompts.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{add}</EmptyContent>
        </Empty>
      ) : (
        <>
          {closed && (
            <Alert>
              <ClockIcon />
              <AlertTitle>WP Manage was off</AlertTitle>
              <AlertDescription>
                From {formatTime(closed.from)} to {formatTime(closed.to)}{' '}
                nothing was checked or backed up. What is overdue runs now, one
                site after the other.
              </AlertDescription>
            </Alert>
          )}
          <ErrorNote>{kumaError}</ErrorNote>
          <Totals sites={sites} summaries={summaries} />
          <Card>
            <CardHeader>
              <CardTitle>Sites</CardTitle>
              <CardDescription>
                Click a site to open its dashboard.
              </CardDescription>
              <CardAction className="flex flex-wrap justify-end gap-2">
                <Link
                  to="/updates"
                  className={cn(
                    buttonVariants({ variant: 'outline', size: 'sm' }),
                  )}
                >
                  Update several sites
                </Link>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={refreshing}
                  onClick={refreshAll}
                >
                  {refreshing && <Spinner data-icon="inline-start" />}
                  {refreshing ? 'Refreshing…' : 'Check again'}
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent>
              <ItemGroup>
                {sites.map((site) => (
                  <SiteItem
                    key={site.id}
                    site={site}
                    summary={{
                      ...summaries[site.id],
                      kuma: kuma?.sites[site.id],
                    }}
                  />
                ))}
              </ItemGroup>
            </CardContent>
          </Card>
        </>
      )}

      <SupportedPluginsCard />

      <ModelCard settings={claude} onSaved={() => router.invalidate()} />

      {kuma && sites.length > 0 && (
        <KumaSettingsCard
          key={kuma.url}
          kuma={kuma}
          sites={sites}
          onSaved={setKuma}
        />
      )}

      {githubResult && 'data' in githubResult && sites.length > 0 && (
        <GithubSettingsCard github={githubResult.data} onSaved={setGithub} />
      )}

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

  const spinner = <Spinner aria-label="Checking" />
  const show = (values: number[]) =>
    values.length ? formatNumber(sum(values)) : '-'
  const source = (values: number[]) =>
    `Data of ${values.length} of ${formatCount(sites.length, 'site')}`
  return (
    <dl
      className="grid grid-cols-2 gap-3 md:grid-cols-4"
      aria-busy={checking || searching}
    >
      <Stat label="Sites" value={sites.length} />
      <Stat
        label="Updates available"
        value={checking ? spinner : show(updates)}
        note={checking ? undefined : source(updates)}
      />
      <Stat
        label="Google clicks, 28 days"
        value={searching ? spinner : show(clicks)}
        note={searching ? undefined : source(clicks)}
      />
      <Stat label="Check failed" value={checking ? spinner : failed} />
    </dl>
  )
}
