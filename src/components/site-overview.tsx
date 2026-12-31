import { Link } from '@tanstack/react-router'
import { cn } from 'cn'
import { Stat } from '@/components/stat'
import { buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { formatCount } from '@/format'
import { countUpdates } from '@/site-status'
import type { SiteStatus, SiteView } from '../../shared/types'

/** Versions and waiting updates of one site. */
export function SiteOverview({
  site,
  status,
}: {
  site: SiteView
  status: SiteStatus
}) {
  const { core, php, plugins } = status
  const updates = countUpdates(status)
  const active = plugins.filter((plugin) => plugin.active).length
  return (
    <Card>
      <CardHeader>
        <CardTitle>WordPress, plugins and themes</CardTitle>
        <CardDescription>
          {updates > 0
            ? `${formatCount(updates, 'update')} waiting.`
            : 'Everything is up to date.'}
          {core.databaseOutdated && ' The WordPress database needs an upgrade.'}
        </CardDescription>
        <CardAction>
          <Link
            to="/sites/$siteId/updates"
            params={{ siteId: String(site.id) }}
            className={cn(
              buttonVariants({
                variant: updates > 0 ? 'default' : 'outline',
              }),
            )}
          >
            {updates > 0 ? 'View updates' : 'Manage plugins'}
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Updates available" value={updates} />
          <Stat label="WordPress" value={core.version} />
          <Stat label="PHP" value={php} />
          <Stat label="Active plugins" value={`${active}/${plugins.length}`} />
        </dl>
      </CardContent>
    </Card>
  )
}
