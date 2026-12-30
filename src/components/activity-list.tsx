import { Badge } from '@/components/ui/badge'
import { formatTime } from '@/format'
import type { Activity } from '../../shared/types'

const SOURCE: Record<Activity['source'], string> = {
  app: 'Kamu',
  prompt: 'Claude',
  monitor: 'Pemantau',
}

export function ActivityList({ activities }: { activities: Activity[] }) {
  if (!activities.length)
    return (
      <p className="text-muted-foreground text-sm">
        Belum ada perubahan yang tercatat.
      </p>
    )
  return (
    <ul className="flex flex-col gap-4 text-sm">
      {activities.map(({ id, source, action, detail, error, createdAt }) => (
        <li key={id} className="flex flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="wrap-anywhere font-medium">{action}</span>
            <Badge variant="outline">{SOURCE[source]}</Badge>
            {error && <Badge variant="destructive">Gagal</Badge>}
          </span>
          {detail && <span className="wrap-anywhere">{detail}</span>}
          {error && (
            <span className="wrap-anywhere text-destructive">{error}</span>
          )}
          <time dateTime={createdAt} className="text-muted-foreground">
            {formatTime(createdAt)}
          </time>
        </li>
      ))}
    </ul>
  )
}
