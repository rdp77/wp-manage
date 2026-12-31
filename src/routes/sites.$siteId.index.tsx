import { createFileRoute, getRouteApi, Link } from '@tanstack/react-router'
import { cn } from 'cn'
import { api, useApi } from '@/api'
import { ActivityList } from '@/components/activity-list'
import { KumaCard } from '@/components/kuma-card'
import { TextLink } from '@/components/links'
import { ErrorNote, Page } from '@/components/page'
import { RecentChats } from '@/components/recent-chats'
import { SearchConsoleCard } from '@/components/search-console-card'
import { SecurityCard } from '@/components/security-card'
import { ConnectorNotice } from '@/components/setup-notice'
import { SiteOverview } from '@/components/site-overview'
import { SiteWarnings } from '@/components/site-warnings'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useMenuUpdate } from '@/installed-plugins'
import type {
  Activity,
  ChatSummary,
  Overview,
  SiteStatus,
  SiteView,
} from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/')({
  loader: async ({ params: { siteId } }) => {
    const [chats, activities, overview] = await Promise.all([
      api<ChatSummary[]>('GET', `/sites/${siteId}/chats`),
      api<Activity[]>('GET', `/sites/${siteId}/activities?limit=5`),
      api<Overview>('GET', '/overview'),
    ])
    return { chats, activities, stored: overview[Number(siteId)] ?? {} }
  },
  component: SiteDashboard,
})
const siteRoute = getRouteApi('/sites/$siteId')

function SiteDashboard() {
  const site = siteRoute.useLoaderData()
  const { chats, activities, stored } = Route.useLoaderData()
  return (
    <Page
      title={site.name}
      description={<TextLink href={site.url}>{site.url}</TextLink>}
    >
      <SiteWarnings summary={stored} />
      <KumaCard key={`kuma-${site.id}`} site={site} />
      <SiteData key={site.id} site={site} stored={stored} />
      <Card>
        <CardHeader>
          <CardTitle>Change history</CardTitle>
          <CardDescription>
            What you or Claude changed on this site through this app.
          </CardDescription>
          <CardAction>
            <Link
              to="/sites/$siteId/activity"
              params={{ siteId: String(site.id) }}
              className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
            >
              View all
            </Link>
          </CardAction>
        </CardHeader>
        <CardContent>
          <ActivityList activities={activities} />
        </CardContent>
      </Card>
      <RecentChats
        chats={chats.slice(0, 5).map((chat) => ({ ...chat, siteId: site.id }))}
      />
    </Page>
  )
}

/** Each part loads by itself, so one that fails does not hide the others. */
function SiteData({
  site,
  stored,
}: {
  site: SiteView
  stored: Overview[number]
}) {
  const { result, reload } = useApi<SiteStatus | null>(
    `/sites/${site.id}/status`,
    stored.status,
  )
  useMenuUpdate(result && 'data' in result ? result.data : null)
  if (result && 'data' in result && !result.data)
    return (
      <ConnectorNotice
        feature="updates, Search Console and security"
        onRetry={reload}
      />
    )
  return (
    <>
      {!result && (
        <div role="status" aria-label="Loading WordPress and plugins">
          <Skeleton className="h-44" />
        </div>
      )}
      {result && 'error' in result && (
        <div className="flex flex-col items-start gap-3">
          <ErrorNote>{result.error}</ErrorNote>
          <Button variant="outline" onClick={reload}>
            Try again
          </Button>
        </div>
      )}
      {result && 'data' in result && result.data && (
        <SiteOverview site={site} status={result.data} />
      )}
      <SearchConsoleCard site={site} stored={stored['search-console']} />
      <SecurityCard site={site} stored={stored.security} />
    </>
  )
}
