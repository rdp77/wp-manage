import { api, useAction, useApi, usePolling } from '@/api'
import { Details } from '@/components/details'
import { GoogleNotice } from '@/components/google-notice'
import { IndexHistory } from '@/components/index-history'
import { TextLink } from '@/components/links'
import { ErrorNote } from '@/components/page'
import { Stat } from '@/components/stat'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { formatTime } from '@/format'
import type {
  IndexCheck,
  IndexedPage,
  IndexReport,
  IndexStatus,
  SiteView,
} from '../../shared/types'

/** Google's reasons, in the words of this app, with what to do. */
const REASONS: Record<string, { label: string; advice: string }> = {
  'Crawled - currently not indexed': {
    label: 'Sudah dibaca Google, tapi tidak dimasukkan',
    advice:
      'Biasanya karena isinya dinilai kurang berguna atau mirip halaman lain. Perbaiki, atau gabungkan yang mirip.',
  },
  'Discovered - currently not indexed': {
    label: 'Sudah ditemukan, tapi belum dibaca',
    advice:
      'Google menunda membacanya. Kurangi halaman yang tidak penting, dan beri tautan dari halaman yang sudah terindeks.',
  },
  'URL is unknown to Google': {
    label: 'Belum dikenal Google',
    advice:
      'Pastikan sitemap sudah dikirim di Search Console, dan ada tautan ke halaman ini.',
  },
  'Duplicate, Google chose different canonical than user': {
    label: 'Dianggap sama dengan halaman lain',
    advice: 'Gabungkan dengan halaman yang mirip, atau bedakan isinya.',
  },
  'Duplicate without user-selected canonical': {
    label: 'Dianggap sama dengan halaman lain',
    advice: 'Gabungkan dengan halaman yang mirip, atau bedakan isinya.',
  },
  "Excluded by 'noindex' tag": {
    label: 'Ditandai noindex',
    advice: 'Ubah di pengaturan Rank Math kalau halaman ini harus muncul.',
  },
  'Page with redirect': {
    label: 'Dialihkan ke alamat lain',
    advice: 'Ini wajar kalau pengalihannya disengaja.',
  },
  'Not found (404)': {
    label: 'Halaman tidak ditemukan saat Google membacanya',
    advice: 'Buka halamannya. Kalau normal, minta Google membacanya lagi.',
  },
  'Soft 404': {
    label: 'Dianggap halaman kosong',
    advice: 'Tambahkan isi yang jelas di halaman ini.',
  },
  'Server error (5xx)': {
    label: 'Situs error saat Google membacanya',
    advice: 'Cek log error di hosting.',
  },
  'Blocked by robots.txt': {
    label: 'Diblokir robots.txt',
    advice: 'Hapus aturan yang memblokirnya di robots.txt.',
  },
}

export function IndexStatusCard({ site }: { site: SiteView }) {
  const path = `/sites/${site.id}`
  const { result, setData } = useApi<IndexStatus>(`${path}/index-status`)
  const { busy, error, run } = useAction()
  const status = result && 'data' in result ? result.data : null
  const check = status?.check ?? null
  const running = check?.running ?? false
  usePolling(`${path}/index-status`, running, setData)

  const start = () =>
    run('start', async () =>
      setData(await api<IndexStatus>('POST', `${path}/index-check`, {})),
    )

  return (
    <Card>
      <CardHeader>
        <CardTitle>Status indeks Google</CardTitle>
        <CardDescription>
          Halaman mana yang masuk Google, dan alasan kalau tidak. Dicek otomatis
          seminggu sekali selama aplikasi menyala.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!result && (
          <div role="status" aria-label="Memuat status indeks">
            <Skeleton className="h-24" />
          </div>
        )}
        {result && 'error' in result && <ErrorNote>{result.error}</ErrorNote>}
        {check && <CheckState site={site} check={check} onRetry={start} />}
        {/* A finished check adds a point, so the chart loads again. */}
        <IndexHistory key={String(running)} site={site} />
        {status && <IndexSummary report={status.report} />}
        <ErrorNote>{error}</ErrorNote>
      </CardContent>
      <CardFooter>
        <Button disabled={busy !== null || running || !status} onClick={start}>
          {running && <Spinner data-icon="inline-start" />}
          {running ? 'Mengecek…' : 'Cek indeks'}
        </Button>
      </CardFooter>
    </Card>
  )
}

/** How far the check is, or why it stopped. */
function CheckState({
  site,
  check: { running, checked, total, missing, error },
  onRetry,
}: {
  site: SiteView
  check: IndexCheck
  onRetry: () => void
}) {
  if (missing)
    return (
      <GoogleNotice
        site={site}
        missing={missing}
        feature="status indeks"
        onRetry={onRetry}
      />
    )
  if (error) return <ErrorNote>{error}</ErrorNote>
  if (!running) return null
  return (
    <div role="status" className="flex flex-col gap-2">
      <Progress
        aria-label="Halaman yang sudah dicek"
        value={checked}
        max={total ?? 1}
      />
      <p className="text-muted-foreground text-sm">
        {checked} dari {total ?? '…'} halaman. Tetap berjalan walau halaman ini
        ditutup.
      </p>
    </div>
  )
}

function IndexSummary({ report }: { report: IndexReport | null }) {
  if (!report)
    return (
      <p className="text-muted-foreground text-sm">
        Belum ada hasil. Setiap halaman butuh sekitar satu detik.
      </p>
    )
  const { pages } = report
  const missing = pages.filter((page) => !page.indexed)
  const groups = Object.entries(Object.groupBy(missing, (page) => page.reason))
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Masuk Google" value={pages.length - missing.length} />
        <Stat label="Tidak masuk" value={missing.length} />
        <Stat label="Sudah dicek" value={pages.length} />
      </dl>
      {groups.map(([reason, group = []]) => (
        <ReasonGroup key={reason} reason={reason} pages={group} />
      ))}
    </>
  )
}

function ReasonGroup({
  reason,
  pages,
}: {
  reason: string
  pages: IndexedPage[]
}) {
  // Google writes some reasons with curly quotes.
  const known = REASONS[reason.replace(/[‘’]/g, "'")]
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-medium text-sm">{known?.label ?? reason}</h3>
      {known && <p className="text-muted-foreground text-sm">{known.advice}</p>}
      <Details title={`Lihat ${pages.length} halaman`}>
        {pages.map(({ url, title, lastCrawl }) => (
          <li key={url} className="flex flex-col">
            <TextLink href={url}>{title || url}</TextLink>
            <span className="text-muted-foreground">
              {lastCrawl
                ? `Terakhir dibaca ${formatTime(lastCrawl)}`
                : 'Belum pernah dibaca'}
            </span>
          </li>
        ))}
      </Details>
    </section>
  )
}
