import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { cn } from 'cn'
import { GlobeIcon, PlusIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, errorMessage } from '@/api'
import { ModelCard } from '@/components/model-card'
import { Page } from '@/components/page'
import { SearchConsoleCard } from '@/components/search-console-card'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import {
  Card,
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
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item'
import { Spinner } from '@/components/ui/spinner'
import type {
  ClaudeSettings,
  RecentChat,
  SiteStatus,
  SiteView,
} from '../../shared/types'

export const Route = createFileRoute('/')({
  loader: async () => {
    const [sites, recent, claude] = await Promise.all([
      api<SiteView[]>('GET', '/sites'),
      api<RecentChat[]>('GET', '/recent-chats'),
      api<ClaudeSettings>('GET', '/claude'),
    ])
    return { sites, recent, claude }
  },
  component: Dashboard,
})

type Check = { status: SiteStatus | null } | { error: string }

/** Checks every site separately, so a slow one does not hold up the page. */
function useChecks(sites: SiteView[]) {
  const [checks, setChecks] = useState<Record<number, Check>>({})
  const ids = sites.map((site) => site.id).join()

  useEffect(() => {
    let active = true
    for (const id of ids.split(',').filter(Boolean))
      api<SiteStatus | null>('GET', `/sites/${id}/status`)
        .then(
          (status): Check => ({ status }),
          (cause): Check => ({ error: errorMessage(cause) }),
        )
        .then((check) => {
          if (active) setChecks((all) => ({ ...all, [id]: check }))
        })
    return () => {
      active = false
    }
  }, [ids])
  return checks
}

const countUpdates = ({ core, plugins }: SiteStatus) =>
  Number(core.newVersion !== null) +
  plugins.filter((plugin) => plugin.newVersion && plugin.canUpdate).length

function Dashboard() {
  const { sites, recent, claude } = Route.useLoaderData()
  const router = useRouter()
  const checks = useChecks(sites)

  const known = sites.flatMap((site) => checks[site.id] ?? [])
  const checking = known.length < sites.length
  const updates = known.reduce(
    (sum, check) =>
      'status' in check && check.status
        ? sum + countUpdates(check.status)
        : sum,
    0,
  )
  const failed = known.filter((check) => 'error' in check).length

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
          <dl className="grid grid-cols-3 gap-3" aria-busy={checking}>
            <Total label="Situs" value={sites.length} />
            <Total label="Update tersedia" value={updates} busy={checking} />
            <Total label="Gagal dicek" value={failed} busy={checking} />
          </dl>
          <Card>
            <CardHeader>
              <CardTitle>Situs</CardTitle>
            </CardHeader>
            <CardContent>
              <ItemGroup>
                {sites.map((site) => (
                  <SiteItem key={site.id} site={site} check={checks[site.id]} />
                ))}
              </ItemGroup>
            </CardContent>
          </Card>
          <SearchConsoleCard sites={sites} />
        </>
      )}

      <ModelCard settings={claude} onSaved={() => router.invalidate()} />

      {recent.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Prompt terakhir</CardTitle>
            <CardDescription>
              Buka untuk melanjutkan percakapan.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-3">
              {recent.map((chat) => (
                <li key={chat.id} className="flex flex-col">
                  <Link
                    to="/sites/$siteId/prompt"
                    params={{ siteId: String(chat.siteId) }}
                    search={{ chat: chat.id }}
                    className="truncate font-medium underline-offset-4 hover:underline"
                  >
                    {chat.title}
                  </Link>
                  <span className="truncate text-muted-foreground text-sm">
                    {chat.siteName}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </Page>
  )
}

function Total({
  label,
  value,
  busy,
}: {
  label: string
  value: number
  busy?: boolean
}) {
  return (
    <div className="flex flex-col-reverse justify-end gap-1 rounded-xl border p-4">
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="flex h-8 items-center font-semibold text-2xl tabular-nums">
        {busy ? <Spinner aria-label="Mengecek" /> : value}
      </dd>
    </div>
  )
}

function SiteItem({ site, check }: { site: SiteView; check?: Check }) {
  const params = { siteId: String(site.id) }
  const link = cn(buttonVariants({ variant: 'outline', size: 'sm' }))
  const forSite = <span className="sr-only"> {site.name}</span>
  return (
    <Item
      variant="outline"
      role="listitem"
      className="relative hover:bg-muted/50"
    >
      <ItemContent className="min-w-48">
        <ItemTitle className="flex-wrap">
          {/* Covers the whole item, so a click anywhere opens the site. */}
          <Link
            to="/sites/$siteId"
            params={params}
            className="underline-offset-4 after:absolute after:inset-0 hover:underline"
          >
            {site.name}
          </Link>
          <CheckBadge check={check} />
        </ItemTitle>
        <ItemDescription className="break-all">{site.url}</ItemDescription>
        {check && 'error' in check && (
          <p className="text-destructive text-sm">{check.error}</p>
        )}
      </ItemContent>
      <ItemActions className="relative">
        <Link to="/sites/$siteId" params={params} className={link}>
          Update{forSite}
        </Link>
        <Link to="/sites/$siteId/prompt" params={params} className={link}>
          Prompt{forSite}
        </Link>
      </ItemActions>
    </Item>
  )
}

function CheckBadge({ check }: { check?: Check }) {
  if (!check) return <Badge variant="outline">Mengecek…</Badge>
  if ('error' in check) return <Badge variant="destructive">Gagal dicek</Badge>
  if (!check.status) return <Badge variant="outline">Tanpa connector</Badge>
  const updates = countUpdates(check.status)
  return (
    <>
      <Badge variant="outline">WordPress {check.status.core.version}</Badge>
      {updates > 0 ? (
        <Badge>{updates} update</Badge>
      ) : (
        <Badge variant="secondary">Terbaru</Badge>
      )}
    </>
  )
}
