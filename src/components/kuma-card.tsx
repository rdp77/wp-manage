import { useApi } from '@/api'
import { ErrorNote } from '@/components/page'
import { Stat } from '@/components/stat'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { formatNumber, formatUptime } from '@/format'
import type { KumaMonitor, KumaView, SiteView } from '../../shared/types'

/** What Uptime Kuma measures of one site. Shows nothing when it is not connected. */
export function KumaCard({ site }: { site: SiteView }) {
  const { result } = useApi<KumaView>('/uptime-kuma')
  if (!result || ('data' in result && !result.data.url)) return null
  const error = 'error' in result ? result.error : result.data.error
  const monitors = 'data' in result ? (result.data.sites[site.id] ?? []) : []
  return (
    <Card>
      <CardHeader>
        <CardTitle>Uptime Kuma</CardTitle>
        <CardDescription>
          Measured by your Uptime Kuma server, also while this app is off.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ErrorNote>{error}</ErrorNote>
        {!error && monitors.length === 0 && (
          <p className="wrap-anywhere text-muted-foreground text-sm">
            Uptime Kuma has no active monitor for {site.url}. Add one there with
            this address.
          </p>
        )}
        {monitors.map((monitor) => (
          <Monitor key={monitor.id} monitor={monitor} />
        ))}
      </CardContent>
    </Card>
  )
}

const STATUS: Record<KumaMonitor['status'], string> = {
  up: 'Up',
  down: 'Down',
  pending: 'Pending',
  maintenance: 'Maintenance',
}

const percent = (value: number | null) =>
  value === null ? '-' : formatUptime(value)

function Monitor({
  monitor: { name, status, responseMs, uptimeDay, uptimeMonth },
}: {
  monitor: KumaMonitor
}) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="wrap-anywhere font-medium text-sm">{name}</h3>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Status"
          value={
            <span className={status === 'down' ? 'text-destructive' : ''}>
              {STATUS[status]}
            </span>
          }
        />
        <Stat
          label="Response"
          value={responseMs === null ? '-' : `${formatNumber(responseMs)} ms`}
        />
        <Stat label="Uptime, 24 hours" value={percent(uptimeDay)} />
        <Stat label="Uptime, 30 days" value={percent(uptimeMonth)} />
      </dl>
    </section>
  )
}
