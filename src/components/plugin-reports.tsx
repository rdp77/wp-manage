import { cn } from 'cn'
import { DownloadIcon, ExternalLinkIcon } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { api, errorMessage, useAction } from '@/api'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import type {
  PluginReport,
  SecurityReport,
  SeoReport,
  SiteView,
} from '../../shared/types'

type Loaded<T> = PluginReport<T> | { error: string } | null

function useReport<T>(path: string) {
  const [result, setResult] = useState<Loaded<T>>(null)
  useEffect(() => {
    let active = true
    setResult(null)
    api<PluginReport<T>>('GET', path)
      .catch((cause) => ({ error: errorMessage(cause) }))
      .then((loaded) => {
        if (active) setResult(loaded)
      })
    return () => {
      active = false
    }
  }, [path])
  return [result, setResult] as const
}

const formatTime = (date: string) =>
  new Date(date).toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })

/** Rank Math and All-In-One Security, for sites that have them. */
export function PluginReports({ site }: { site: SiteView }) {
  const [seo, setSeo] = useReport<SeoReport>(`/sites/${site.id}/seo`)
  const [security, setSecurity] = useReport<SecurityReport>(
    `/sites/${site.id}/security`,
  )
  const lacks = (result: Loaded<unknown>, what: string) =>
    result !== null && 'missing' in result && result.missing === what

  if (lacks(seo, 'connector') || lacks(security, 'connector'))
    return (
      <Alert>
        <DownloadIcon />
        <AlertTitle>Perbarui WP Manage Connector</AlertTitle>
        <AlertDescription>
          <p>
            Data Rank Math dan All-In-One Security butuh connector versi
            terbaru.{' '}
            <a href="/api/connector.zip" download>
              Unduh connector
            </a>
            , unggah di wp-admin lewat Plugins, Add New, Upload Plugin, lalu
            pilih "Replace current with uploaded".
          </p>
        </AlertDescription>
      </Alert>
    )

  return (
    <>
      {!lacks(seo, 'plugin') && (
        <ReportCard title="SEO" plugin="Rank Math" result={seo}>
          {(report) => <Seo site={site} report={report} onChange={setSeo} />}
        </ReportCard>
      )}
      {!lacks(security, 'plugin') && (
        <ReportCard
          title="Keamanan"
          plugin="All-In-One Security"
          result={security}
        >
          {(report) => (
            <Security site={site} report={report} onChange={setSecurity} />
          )}
        </ReportCard>
      )}
    </>
  )
}

function ReportCard<T>({
  title,
  plugin,
  result,
  children,
}: {
  title: string
  plugin: string
  result: Loaded<T>
  children: (report: T) => ReactNode
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>Dari plugin {plugin}.</CardDescription>
      </CardHeader>
      {result && 'report' in result ? (
        children(result.report)
      ) : (
        <CardContent>
          {result && 'error' in result ? (
            <ErrorNote>{result.error}</ErrorNote>
          ) : (
            <div role="status" aria-label={`Memuat ${title}`}>
              <Skeleton className="h-24" />
            </div>
          )}
        </CardContent>
      )}
    </Card>
  )
}

function Figure({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col-reverse justify-end gap-1 rounded-xl border p-4">
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="font-semibold text-2xl tabular-nums">{value}</dd>
    </div>
  )
}

function Details({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Collapsible className="flex flex-col items-start gap-3">
      <CollapsibleTrigger render={<Button variant="outline" size="sm" />}>
        {title}
      </CollapsibleTrigger>
      <CollapsibleContent className="w-full">
        <ul className="flex flex-col gap-3 text-sm">{children}</ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

function AdminLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cn(buttonVariants({ variant: 'outline' }))}
    >
      {children}
      <ExternalLinkIcon data-icon="inline-end" />
    </a>
  )
}

function Seo({
  site,
  report: { posts, worst, audit },
  onChange,
}: {
  site: SiteView
  report: SeoReport
  onChange: (result: PluginReport<SeoReport>) => void
}) {
  const { busy, error, run } = useAction()
  return (
    <>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Figure
            label="Skor audit situs"
            value={audit ? `${audit.score}/100` : '-'}
          />
          <Figure label="Konten skor baik" value={posts.good} />
          <Figure
            label="Konten perlu diperbaiki"
            value={posts.fair + posts.bad}
          />
          <Figure label="Konten belum dinilai" value={posts.unscored} />
        </dl>
        <p className="text-muted-foreground text-sm">
          {audit
            ? `Audit terakhir ${formatTime(audit.date)}.`
            : 'Audit situs belum pernah dijalankan.'}{' '}
          {audit &&
            !audit.complete &&
            'Server Rank Math tidak terjangkau, jadi skor ini hanya dari sebagian tes. '}
          Dari {posts.total} konten yang terbit, skor baik berarti di atas 80.
          Rank Math baru menilai konten setelah dibuka di editornya.
        </p>
        {audit && audit.problems.length > 0 && (
          <Details title={`Lihat ${audit.problems.length} masalah audit`}>
            {audit.problems.map((problem) => (
              <li key={problem.id} className="flex flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  {problem.title}
                  <Badge
                    variant={
                      problem.status === 'fail' ? 'destructive' : 'outline'
                    }
                  >
                    {problem.status === 'fail' ? 'Gagal' : 'Peringatan'}
                  </Badge>
                </span>
                <span className="wrap-anywhere text-muted-foreground">
                  {problem.detail}
                </span>
              </li>
            ))}
          </Details>
        )}
        {worst.length > 0 && (
          <Details title="Lihat konten dengan skor terendah">
            {worst.map((post) => (
              <li
                key={post.id}
                className="flex items-start justify-between gap-4"
              >
                <a
                  href={post.editUrl ?? post.url}
                  target="_blank"
                  rel="noreferrer"
                  className="wrap-anywhere underline-offset-4 hover:underline"
                >
                  {post.title}
                </a>
                <span className="tabular-nums">{post.score}</span>
              </li>
            ))}
          </Details>
        )}
        <ErrorNote>{error}</ErrorNote>
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        <Button
          disabled={busy !== null}
          onClick={() =>
            run('audit', async () => {
              const result = await api<PluginReport<SeoReport>>(
                'POST',
                `/sites/${site.id}/seo-audit`,
                {},
              )
              if ('report' in result && !result.report.audit)
                throw new Error(
                  'Rank Math tidak memberi hasil audit. Pastikan modul SEO Analysis aktif dan versinya terbaru.',
                )
              onChange(result)
            })
          }
        >
          {busy && <Spinner data-icon="inline-start" />}
          {busy ? 'Mengaudit…' : 'Jalankan audit'}
        </Button>
        <AdminLink href={`${site.url}/wp-admin/admin.php?page=rank-math`}>
          Buka Rank Math
        </AdminLink>
      </CardFooter>
    </>
  )
}

const LEVELS = ['', 'Dasar', 'Menengah', 'Lanjutan']

function Security({
  site,
  report: { score, maxScore, inactive, lockedIps, failedLogins },
  onChange,
}: {
  site: SiteView
  report: SecurityReport
  onChange: (result: PluginReport<SecurityReport>) => void
}) {
  const { busy, error, run } = useAction()
  const unlock = (ip: string) =>
    run(ip, async () => {
      await api('POST', `/sites/${site.id}/unlock-ip`, { ip })
      onChange(await api('GET', `/sites/${site.id}/security`))
    })
  return (
    <>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Figure label="Skor keamanan" value={`${score}/${maxScore}`} />
          <Figure label="Perlindungan nonaktif" value={inactive.length} />
          <Figure label="IP terkunci" value={lockedIps.length} />
          <Figure
            label={`Login gagal, ${failedLogins.days} hari`}
            value={failedLogins.total.toLocaleString('id-ID')}
          />
        </dl>
        {lockedIps.length > 0 && (
          <section className="flex flex-col gap-3">
            <h3 className="font-medium text-sm">IP terkunci</h3>
            <ul className="flex flex-col gap-3 text-sm">
              {lockedIps.map(({ ip, user, until }) => (
                <li
                  key={`${ip} ${user} ${until}`}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="wrap-anywhere">{ip}</span>
                    <span className="wrap-anywhere text-muted-foreground">
                      {user && `Username ${user}, `}sampai {formatTime(until)}
                    </span>
                  </span>
                  <ConfirmButton
                    variant="outline"
                    size="sm"
                    disabled={busy !== null}
                    title={`Buka kunci ${ip}?`}
                    description="Alamat ini bisa mencoba login lagi. Lakukan hanya kalau kamu mengenalinya."
                    confirmLabel="Buka kunci"
                    onConfirm={() => unlock(ip)}
                  >
                    Buka kunci<span className="sr-only"> {ip}</span>
                  </ConfirmButton>
                </li>
              ))}
            </ul>
          </section>
        )}
        {inactive.length > 0 && (
          <Details title={`Lihat ${inactive.length} perlindungan nonaktif`}>
            {inactive.map((item) => (
              <li
                key={item.id}
                className="flex items-start justify-between gap-4"
              >
                <span className="flex flex-col">
                  {item.name}
                  {item.blocksThisApp && (
                    <span className="text-muted-foreground">
                      Biarkan nonaktif. Kalau dinyalakan, WP Manage tidak bisa
                      lagi terhubung ke situs ini.
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <Badge variant="outline">{LEVELS[item.level]}</Badge>
                  <span className="tabular-nums">+{item.points}</span>
                </span>
              </li>
            ))}
          </Details>
        )}
        {failedLogins.ips.length > 0 && (
          <Details title="Lihat IP dengan login gagal terbanyak">
            {failedLogins.ips.map(({ ip, attempts, latest }) => (
              <li key={ip} className="flex items-start justify-between gap-4">
                <span className="flex min-w-0 flex-col">
                  <span className="wrap-anywhere">{ip}</span>
                  <span className="text-muted-foreground">
                    Terakhir {formatTime(latest)}
                  </span>
                </span>
                <span className="tabular-nums">{attempts} kali</span>
              </li>
            ))}
          </Details>
        )}
        <ErrorNote>{error}</ErrorNote>
      </CardContent>
      <CardFooter>
        <AdminLink href={`${site.url}/wp-admin/admin.php?page=aiowpsec`}>
          Buka All-In-One Security
        </AdminLink>
      </CardFooter>
    </>
  )
}
