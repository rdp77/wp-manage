import { Link } from '@tanstack/react-router'
import { cn } from 'cn'
import type { Loaded } from '@/api'
import { SiteWarnings } from '@/components/site-warnings'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from '@/components/ui/item'
import { formatCount, formatNumber, formatTime, formatUptime } from '@/format'
import type { SiteSummary } from '@/overview'
import { countUpdates } from '@/site-status'
import type { SiteView } from '../../shared/types'

/** A site on the main dashboard. Opens the dashboard of that site. */
export function SiteItem({
  site,
  summary,
}: {
  site: SiteView
  summary: SiteSummary
}) {
  const {
    status,
    'search-console': search,
    seo,
    security,
    backup,
    kuma = [],
  } = summary
  const params = { siteId: String(site.id) }
  const button = cn(buttonVariants({ variant: 'outline', size: 'sm' }))
  const forSite = <span className="sr-only"> {site.name}</span>
  const numbers = [
    describe('Google clicks', search, (report) =>
      formatNumber(report.current.clicks),
    ),
    describe('SEO audit', seo, ({ audit }) =>
      audit ? `${audit.score}/100` : 'none yet',
    ),
    describe(
      'Security',
      security,
      ({ score, maxScore }) => `${score}/${maxScore}`,
    ),
    ...kuma
      .filter((monitor) => monitor.uptimeMonth !== null)
      .map(
        ({ name, uptimeMonth }) =>
          `${kuma.length > 1 ? `${name}, uptime` : 'Uptime'} 30 days: ${formatUptime(uptimeMonth ?? 0)}`,
      ),
    backup &&
      `Last backup: ${backup.data.last ? formatTime(backup.data.last) : 'none yet'}`,
  ].filter((text) => typeof text === 'string')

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
          <StatusBadges status={status} />
        </ItemTitle>
        <ItemDescription className="break-all">{site.url}</ItemDescription>
        {numbers.length > 0 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {numbers.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        )}
        <SiteWarnings summary={summary} />
        {status && 'error' in status && (
          <p className="text-destructive text-sm">{status.error}</p>
        )}
      </ItemContent>
      <ItemActions className="relative">
        <Link to="/sites/$siteId/updates" params={params} className={button}>
          Update{forSite}
        </Link>
        <Link to="/sites/$siteId/prompt" params={params} className={button}>
          Prompt{forSite}
        </Link>
      </ItemActions>
    </Item>
  )
}

/** Null when the site does not have the plugin behind this number. */
function describe<T>(
  label: string,
  result: Loaded<{ report: T } | { missing: string }> | undefined,
  format: (report: T) => string,
) {
  if (!result) return `${label}: loading…`
  if ('error' in result) return `${label}: failed to load`
  return 'report' in result.data
    ? `${label}: ${format(result.data.report)}`
    : null
}

function StatusBadges({ status }: { status: SiteSummary['status'] }) {
  if (!status) return <Badge variant="outline">Checking…</Badge>
  if ('error' in status)
    return <Badge variant="destructive">Check failed</Badge>
  if (!status.data) return <Badge variant="outline">No connector</Badge>
  const updates = countUpdates(status.data)
  return (
    <>
      <Badge variant="outline">WordPress {status.data.core.version}</Badge>
      {updates > 0 ? (
        <Badge>{formatCount(updates, 'update')}</Badge>
      ) : (
        <Badge variant="secondary">Up to date</Badge>
      )}
    </>
  )
}
