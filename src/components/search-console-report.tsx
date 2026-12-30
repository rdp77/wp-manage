import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import { TextLink } from '@/components/links'
import { Stat } from '@/components/stat'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { formatDay, formatNumber, formatPercent } from '@/format'
import type { SearchReport, SearchRow } from '../../shared/types'

const formatPosition = (value: number) =>
  value ? formatNumber(value, { maximumFractionDigits: 1 }) : '-'

export function SearchConsoleReport(report: SearchReport) {
  const { current, previous, days, queries, pages } = report
  if (!current.impressions)
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>No data yet</EmptyTitle>
          <EmptyDescription>
            This site did not appear in Google Search from{' '}
            {formatDay(report.startDate)} to {formatDay(report.endDate)}.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  return (
    <div className="flex flex-col gap-6">
      <p className="text-muted-foreground text-sm">
        {formatDay(report.startDate)} to {formatDay(report.endDate)}, compared
        with the 28 days before. The last three days are left out because their
        data is incomplete.
      </p>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Clicks"
          value={formatNumber(current.clicks)}
          note={`Before: ${formatNumber(previous.clicks)}`}
        />
        <Stat
          label="Impressions"
          value={formatNumber(current.impressions)}
          note={`Before: ${formatNumber(previous.impressions)}`}
        />
        <Stat
          label="CTR"
          value={formatPercent(current.ctr)}
          note={`Before: ${formatPercent(previous.ctr)}`}
        />
        <Stat
          label="Average position"
          value={formatPosition(current.position)}
          note={`Before: ${formatPosition(previous.position)}`}
        />
      </dl>
      <div className="grid gap-6 md:grid-cols-2">
        <Trend
          title="Clicks per day"
          name="clicks"
          label="Clicks"
          days={days}
        />
        <Trend
          title="Impressions per day"
          name="impressions"
          label="Impressions"
          days={days}
        />
      </div>
      <TopTable title="Top queries" column="Query" rows={queries} />
      <TopTable title="Top pages" column="Page" rows={pages} />
    </div>
  )
}

function Trend({
  title,
  name,
  label,
  days,
}: {
  title: string
  name: 'clicks' | 'impressions'
  label: string
  days: SearchReport['days']
}) {
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <figcaption className="font-medium text-sm">{title}</figcaption>
      <ChartContainer
        config={{ [name]: { label, color: 'var(--primary)' } }}
        className="aspect-auto h-48 w-full"
      >
        <LineChart data={days} syncId="search-console">
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={formatDay}
            tickLine={false}
            axisLine={false}
            minTickGap={32}
          />
          <YAxis
            width="auto"
            allowDecimals={false}
            tickFormatter={(value: number) => formatNumber(value)}
            tickLine={false}
            axisLine={false}
          />
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(date) => formatDay(String(date))}
              />
            }
          />
          <Line
            dataKey={name}
            stroke={`var(--color-${name})`}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ChartContainer>
    </figure>
  )
}

/** Shows a page of the site by its path, which is what tells pages apart. */
function RowName({ name }: { name: string }) {
  const url = /^https?:/.test(name) ? URL.parse(name) : null
  if (!url) return name
  return <TextLink href={url.href}>{url.pathname + url.search}</TextLink>
}

function TopTable({
  title,
  column,
  rows,
}: {
  title: string
  column: string
  rows: SearchRow[]
}) {
  if (!rows.length) return null
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-medium text-sm">{title}</h3>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{column}</TableHead>
            <TableHead className="text-right">Clicks</TableHead>
            <TableHead className="text-right">Impressions</TableHead>
            <TableHead className="text-right">Position</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key}>
              <TableCell className="wrap-anywhere min-w-24 whitespace-normal">
                <RowName name={row.key} />
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatNumber(row.clicks)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatNumber(row.impressions)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatPosition(row.position)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}
