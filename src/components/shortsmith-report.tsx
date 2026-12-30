import { api, useAction, usePolling } from '@/api'
import { ArticleItem } from '@/components/article-item'
import { Details } from '@/components/details'
import { ButtonLink } from '@/components/links'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { PluginActivity, PluginProblem } from '@/components/plugin-state'
import { Stat } from '@/components/stat'
import { Button } from '@/components/ui/button'
import { CardContent, CardFooter } from '@/components/ui/card'
import { ItemGroup } from '@/components/ui/item'
import { formatLimit, formatTime } from '@/format'
import type {
  PluginReport,
  ShortsmithReport,
  ShortsmithStatus,
  SiteView,
} from '../../shared/types'

const STATUS: Record<ShortsmithStatus, string> = {
  pending: 'Menunggu',
  processing: 'Diproses',
  needs_transcript: 'Butuh transkrip',
  published: 'Terbit',
  scheduled: 'Terjadwal',
  drafted: 'Draf',
  dryrun: 'Uji coba',
  failed: 'Gagal',
  duplicate: 'Duplikat',
  skipped: 'Dilewati',
}

const COST =
  'Ini memakai token AI di Shortsmith. Artikelnya bisa langsung terbit, tergantung pengaturan Shortsmith.'

type Result = PluginReport<ShortsmithReport>

export function ShortsmithReportView({
  site,
  report,
  onChange,
}: {
  site: SiteView
  report: ShortsmithReport
  onChange: (result: Result) => void
}) {
  const { counts, waiting, videos, running } = report
  const path = `/sites/${site.id}/shortsmith`
  const { busy, error, run } = useAction()
  const working = running || waiting.length > 0
  usePolling(path, working, onChange)

  const start = (job: { kind: 'run' | 'fetch'; videoId?: string }) =>
    run(job.kind, async () => {
      await api('POST', `${path}/jobs`, job)
      onChange(await api<Result>('GET', path))
    })
  const disabled = busy !== null || report.problem !== ''

  const activity = running ? 'Sedang bekerja' : 'Menunggu giliran'

  return (
    <>
      <CardContent className="flex flex-col gap-4">
        <PluginProblem plugin="Shortsmith">{report.problem}</PluginProblem>
        <PluginActivity title={working ? activity : null}>
          {running ? report.message : waiting[0]}
        </PluginActivity>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Video menunggu" value={counts.pending ?? 0} />
          <Stat label="Artikel terbit" value={counts.published ?? 0} />
          <Stat label="Butuh transkrip" value={counts.needs_transcript ?? 0} />
          <Stat label="Gagal" value={counts.failed ?? 0} />
        </dl>
        <p className="text-muted-foreground text-sm">
          {report.automatic && report.nextRun
            ? `Jadwal berikutnya ${formatTime(report.nextRun)}.`
            : 'Jadwal mingguan nonaktif.'}{' '}
          {report.lastRun
            ? `Terakhir berjalan ${formatTime(report.lastRun)}.`
            : 'Belum pernah berjalan.'}{' '}
          Token bulan ini {formatLimit(report.tokens, report.tokenBudget)}.
        </p>
        {waiting.length > 1 && (
          <Details title={`Lihat ${waiting.length} pekerjaan yang antre`}>
            {waiting.map((job) => (
              <li key={job}>{job}</li>
            ))}
          </Details>
        )}
        <ErrorNote>{error}</ErrorNote>
        {videos.length === 0 && (
          <p className="text-muted-foreground text-sm">
            Belum ada video. Klik "Cari video baru" untuk mengambilnya dari
            YouTube.
          </p>
        )}
        <ItemGroup>
          {videos.map((video) => (
            <ArticleItem
              key={video.videoId}
              title={video.title}
              status={STATUS[video.status]}
              failed={video.status === 'failed'}
              message={video.message}
              articles={video.articles}
              action={
                video.canWrite && (
                  <ConfirmButton
                    variant="outline"
                    size="sm"
                    disabled={disabled}
                    title={`Tulis artikel dari "${video.title}"?`}
                    description={COST}
                    confirmLabel="Tulis"
                    onConfirm={() =>
                      start({ kind: 'run', videoId: video.videoId })
                    }
                  >
                    Tulis<span className="sr-only"> {video.title}</span>
                  </ConfirmButton>
                )
              }
            />
          ))}
        </ItemGroup>
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        <ConfirmButton
          disabled={disabled}
          title="Proses video yang menunggu?"
          description={COST}
          confirmLabel="Proses"
          onConfirm={() => start({ kind: 'run' })}
        >
          Proses sekarang
        </ConfirmButton>
        <Button
          variant="outline"
          disabled={disabled}
          onClick={() => start({ kind: 'fetch' })}
        >
          Cari video baru
        </Button>
        <ButtonLink href={`${site.url}/wp-admin/admin.php?page=shortsmith`}>
          Buka Shortsmith
        </ButtonLink>
      </CardFooter>
    </>
  )
}
