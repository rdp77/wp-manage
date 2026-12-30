import { cn } from 'cn'
import { DownloadIcon } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import { api, errorMessage } from '@/api'
import { ErrorNote } from '@/components/page'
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
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type {
  SearchReport,
  SearchResult,
  SearchRow,
  SiteView,
} from '../../shared/types'

const format = (value: number, options?: Intl.NumberFormatOptions) =>
  value.toLocaleString('id-ID', options)
const formatPercent = (value: number) =>
  format(value, { style: 'percent', maximumFractionDigits: 1 })
const formatPosition = (value: number) =>
  value ? format(value, { maximumFractionDigits: 1 }) : '-'
const formatDate = (date: string) =>
  new Date(date).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })

export function SearchConsoleCard({ sites }: { sites: SiteView[] }) {
  const [chosen, setChosen] = useState<number | null>(null)
  const site = sites.find(({ id }) => id === chosen) ?? sites[0]
  return (
    <Card>
      <CardHeader>
        <CardTitle>Google Search Console</CardTitle>
        <CardDescription>
          Performa di pencarian Google, lewat plugin Site Kit by Google.
        </CardDescription>
        {sites.length > 1 && (
          <CardAction>
            <NativeSelect
              aria-label="Situs untuk Search Console"
              value={site.id}
              onChange={(event) => setChosen(Number(event.target.value))}
            >
              {sites.map(({ id, name }) => (
                <NativeSelectOption key={id} value={id}>
                  {name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        <Search key={site.id} site={site} />
      </CardContent>
    </Card>
  )
}

function Search({ site }: { site: SiteView }) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<SearchResult | { error: string } | null>(
    null,
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt loads again
  useEffect(() => {
    let active = true
    setResult(null)
    api<SearchResult>('GET', `/sites/${site.id}/search-console`)
      .catch((cause) => ({ error: errorMessage(cause) }))
      .then((loaded) => {
        if (active) setResult(loaded)
      })
    return () => {
      active = false
    }
  }, [site.id, attempt])

  const retry = (
    <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
      Cek lagi
    </Button>
  )

  if (!result)
    return (
      <div role="status" aria-label="Mengambil data Search Console">
        <Skeleton className="h-64" />
      </div>
    )
  if ('error' in result)
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorNote>{result.error}</ErrorNote>
        {retry}
      </div>
    )
  if ('missing' in result)
    return <Missing site={site} missing={result.missing} retry={retry} />
  return <Report {...result.report} />
}

function Missing({
  site,
  missing,
  retry,
}: {
  site: SiteView
  missing: 'connector' | 'site-kit' | 'google-account'
  retry: ReactNode
}) {
  const { title, text, href, label } = {
    connector: {
      title: 'Perlu WP Manage Connector versi terbaru',
      text: 'Unduh, lalu unggah di wp-admin lewat Plugins, Add New, Upload Plugin. Kalau versi lama sudah terpasang, pilih "Replace current with uploaded".',
      href: '/api/connector.zip',
      label: 'Unduh connector',
    },
    'site-kit': {
      title: 'Site Kit by Google belum aktif',
      text: 'Pasang dan aktifkan plugin Site Kit by Google di situs ini, lalu hubungkan akun Google-mu.',
      href: `${site.url}/wp-admin/plugin-install.php?s=google-site-kit&tab=search&type=term`,
      label: 'Buka wp-admin',
    },
    'google-account': {
      title: 'Akun Google belum terhubung',
      text: `Login ke wp-admin sebagai ${site.username}, lalu hubungkan akun Google di Site Kit. Setiap user WordPress punya sambungan sendiri.`,
      href: `${site.url}/wp-admin/admin.php?page=googlesitekit-splash`,
      label: 'Buka Site Kit',
    },
  }[missing]
  const isDownload = missing === 'connector'
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="flex-row flex-wrap justify-center">
        <a
          href={href}
          className={cn(buttonVariants())}
          {...(isDownload
            ? { download: true }
            : { target: '_blank', rel: 'noreferrer' })}
        >
          {isDownload && <DownloadIcon data-icon="inline-start" />}
          {label}
        </a>
        {retry}
      </EmptyContent>
    </Empty>
  )
}

function Report(report: SearchReport) {
  const { current, previous, days, queries, pages } = report
  if (!current.impressions)
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>Belum ada data</EmptyTitle>
          <EmptyDescription>
            Situs ini tidak muncul di pencarian Google dari{' '}
            {formatDate(report.startDate)} sampai {formatDate(report.endDate)}.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  return (
    <div className="flex flex-col gap-6">
      <p className="text-muted-foreground text-sm">
        {formatDate(report.startDate)} sampai {formatDate(report.endDate)},
        dibandingkan dengan 28 hari sebelumnya. Tiga hari terakhir belum
        dihitung karena datanya belum lengkap.
      </p>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Metric
          label="Klik"
          value={format(current.clicks)}
          before={format(previous.clicks)}
        />
        <Metric
          label="Tayangan"
          value={format(current.impressions)}
          before={format(previous.impressions)}
        />
        <Metric
          label="CTR"
          value={formatPercent(current.ctr)}
          before={formatPercent(previous.ctr)}
        />
        <Metric
          label="Posisi rata-rata"
          value={formatPosition(current.position)}
          before={formatPosition(previous.position)}
        />
      </dl>
      <div className="grid gap-6 md:grid-cols-2">
        <Trend title="Klik per hari" name="clicks" label="Klik" days={days} />
        <Trend
          title="Tayangan per hari"
          name="impressions"
          label="Tayangan"
          days={days}
        />
      </div>
      <TopTable title="Kata kunci teratas" column="Kata kunci" rows={queries} />
      <TopTable title="Halaman teratas" column="Halaman" rows={pages} />
    </div>
  )
}

function Metric({
  label,
  value,
  before,
}: {
  label: string
  value: string
  before: string
}) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border p-4">
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="font-semibold text-2xl tabular-nums">{value}</dd>
      <dd className="text-muted-foreground text-sm">Sebelumnya {before}</dd>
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
            tickFormatter={formatDate}
            tickLine={false}
            axisLine={false}
            minTickGap={32}
          />
          <YAxis
            width="auto"
            allowDecimals={false}
            tickFormatter={(value: number) => format(value)}
            tickLine={false}
            axisLine={false}
          />
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={(date) => formatDate(String(date))}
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
  return (
    <a
      href={url.href}
      target="_blank"
      rel="noreferrer"
      className="underline-offset-4 hover:underline"
    >
      {url.pathname + url.search}
    </a>
  )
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
            <TableHead className="text-right">Klik</TableHead>
            <TableHead className="text-right">Tayangan</TableHead>
            <TableHead className="text-right">Posisi</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key}>
              <TableCell className="wrap-anywhere min-w-24 whitespace-normal">
                <RowName name={row.key} />
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {format(row.clicks)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {format(row.impressions)}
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
