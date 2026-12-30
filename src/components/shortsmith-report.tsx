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
  pending: 'Waiting',
  processing: 'Processing',
  needs_transcript: 'Needs a transcript',
  published: 'Published',
  scheduled: 'Scheduled',
  drafted: 'Draft',
  dryrun: 'Test run',
  failed: 'Failed',
  duplicate: 'Duplicate',
  skipped: 'Skipped',
}

const COST =
  'This uses AI tokens in Shortsmith. The articles may go live at once, depending on the Shortsmith settings.'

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

  const activity = running ? 'Working' : 'Waiting for its turn'

  return (
    <>
      <CardContent className="flex flex-col gap-4">
        <PluginProblem plugin="Shortsmith">{report.problem}</PluginProblem>
        <PluginActivity title={working ? activity : null}>
          {running ? report.message : waiting[0]}
        </PluginActivity>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Videos waiting" value={counts.pending ?? 0} />
          <Stat label="Articles published" value={counts.published ?? 0} />
          <Stat
            label="Need a transcript"
            value={counts.needs_transcript ?? 0}
          />
          <Stat label="Failed" value={counts.failed ?? 0} />
        </dl>
        <p className="text-muted-foreground text-sm">
          {report.automatic && report.nextRun
            ? `Next run ${formatTime(report.nextRun)}.`
            : 'The weekly schedule is off.'}{' '}
          {report.lastRun
            ? `Last run ${formatTime(report.lastRun)}.`
            : 'It has never run.'}{' '}
          Tokens this month: {formatLimit(report.tokens, report.tokenBudget)}.
        </p>
        {waiting.length > 1 && (
          <Details title={`Show ${waiting.length} waiting jobs`}>
            {waiting.map((job) => (
              <li key={job}>{job}</li>
            ))}
          </Details>
        )}
        <ErrorNote>{error}</ErrorNote>
        {videos.length === 0 && (
          <p className="text-muted-foreground text-sm">
            No videos yet. Click "Find new videos" to get them from YouTube.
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
                    title={`Write an article from "${video.title}"?`}
                    description={COST}
                    confirmLabel="Write"
                    onConfirm={() =>
                      start({ kind: 'run', videoId: video.videoId })
                    }
                  >
                    Write<span className="sr-only"> {video.title}</span>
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
          title="Process the waiting videos?"
          description={COST}
          confirmLabel="Process"
          onConfirm={() => start({ kind: 'run' })}
        >
          Process now
        </ConfirmButton>
        <Button
          variant="outline"
          disabled={disabled}
          onClick={() => start({ kind: 'fetch' })}
        >
          Find new videos
        </Button>
        <ButtonLink href={`${site.url}/wp-admin/admin.php?page=shortsmith`}>
          Open Shortsmith
        </ButtonLink>
      </CardFooter>
    </>
  )
}
