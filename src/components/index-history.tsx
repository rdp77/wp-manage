import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import { useApi } from '@/api'
import { ErrorNote } from '@/components/page'
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart'
import { formatDay } from '@/format'
import type { IndexPoint, SiteView } from '../../shared/types'

const CONFIG = {
  indexed: { label: 'Masuk Google', color: 'var(--primary)' },
  total: { label: 'Semua halaman', color: 'var(--muted-foreground)' },
}

/** How the number of indexed pages develops, one point per complete check. */
export function IndexHistory({ site }: { site: SiteView }) {
  const { result } = useApi<IndexPoint[]>(`/sites/${site.id}/index-history`)
  if (!result) return null
  if ('error' in result) return <ErrorNote>{result.error}</ErrorNote>
  const points = result.data
  if (!points.length) return null
  if (points.length === 1)
    return (
      <p className="text-muted-foreground text-sm">
        Grafik muncul setelah pengecekan berikutnya. Aplikasi mengecek otomatis
        seminggu sekali selama menyala.
      </p>
    )
  // Real distances in time, because checks can also be started by hand.
  const data = points.map((point) => ({
    ...point,
    time: Date.parse(point.day),
  }))
  const showDay = (time: number) => formatDay(new Date(time).toISOString())
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <figcaption className="font-medium text-sm">
        Halaman yang masuk Google
      </figcaption>
      <ChartContainer config={CONFIG} className="aspect-auto h-56 w-full">
        <LineChart data={data} margin={{ left: 0, right: 16 }}>
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="time"
            type="number"
            scale="time"
            domain={['dataMin', 'dataMax']}
            ticks={data.map((point) => point.time)}
            tickFormatter={showDay}
            tickLine={false}
            axisLine={false}
            minTickGap={32}
          />
          <YAxis
            width="auto"
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
          />
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(_, items) =>
                  formatDay(String(items[0]?.payload.day))
                }
              />
            }
          />
          <ChartLegend content={<ChartLegendContent />} />
          <Line
            dataKey="total"
            stroke="var(--color-total)"
            strokeWidth={2}
            strokeDasharray="4 4"
            dot={false}
            isAnimationActive={false}
          />
          <Line
            dataKey="indexed"
            stroke="var(--color-indexed)"
            strokeWidth={2}
            dot={{ r: 4, fill: 'var(--color-indexed)' }}
            isAnimationActive={false}
          />
        </LineChart>
      </ChartContainer>
    </figure>
  )
}
