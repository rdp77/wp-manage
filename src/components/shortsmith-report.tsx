import { api, useAction, usePolling } from '@/api'
import { ActionMenu, type MenuAction } from '@/components/action-menu'
import { Details } from '@/components/details'
import { ButtonLink, TextLink } from '@/components/links'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { PluginActivity, PluginProblem } from '@/components/plugin-state'
import {
  COST,
  type ShortsmithJobInput,
  VideoList,
} from '@/components/shortsmith-list'
import { Stat } from '@/components/stat'
import { Button } from '@/components/ui/button'
import { CardContent } from '@/components/ui/card'
import {
  formatArticleSearch,
  formatCount,
  formatLimit,
  formatTime,
} from '@/format'
import { usePluginList } from '@/plugin-list'
import type {
  PluginReport,
  ShortsmithReport,
  SiteView,
} from '../../shared/types'

export function ShortsmithReportView({
  site,
  report,
  onChange,
}: {
  site: SiteView
  report: ShortsmithReport
  onChange: (result: PluginReport<ShortsmithReport>) => void
}) {
  const { counts, waiting, running, jobs, google } = report
  const path = `/sites/${site.id}/shortsmith`
  const list = usePluginList(path, onChange)
  const { busy, error, run } = useAction()
  const working = running || waiting.length > 0
  usePolling(list.listPath, working, onChange)

  const start = (job: ShortsmithJobInput) =>
    run(job.kind, async () => {
      await api('POST', `${path}/jobs`, job)
      await list.reload()
    })
  const cancel = (id: number) =>
    run('cancel', async () => {
      await api('POST', `${path}/cancel-job`, { id })
      await list.reload()
    })
  const disabled = busy !== null || report.problem !== ''

  const activity = running ? 'Working' : 'Waiting for its turn'

  return (
    <CardContent className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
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
        {jobs && (
          <ActionMenu
            name="All videos"
            disabled={disabled}
            actions={allActions(report, start)}
          />
        )}
      </div>
      <ErrorNote>{error}</ErrorNote>
      <PluginProblem plugin="Shortsmith">{report.problem}</PluginProblem>
      <PluginActivity title={working ? activity : null}>
        {running ? report.message : waiting[0]}
      </PluginActivity>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Videos waiting" value={counts.pending ?? 0} />
        <Stat label="Articles published" value={counts.published ?? 0} />
        <Stat label="Need a transcript" value={counts.needs_transcript ?? 0} />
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
      {jobs ? (
        <WaitingJobs jobs={jobs} disabled={busy !== null} onCancel={cancel} />
      ) : (
        <p className="text-muted-foreground text-sm">
          Update the WP Manage Connector on the "Updates" page to use everything
          on this page: searching, transcripts, publishing, the log, and more.
        </p>
      )}
      {google && <CloseToTop google={google} />}
      <VideoList
        path={path}
        report={report}
        list={list}
        busy={busy !== null}
        onStart={start}
      />
    </CardContent>
  )
}

/** Articles that a better text helps the most. */
function CloseToTop({
  google: { updatedAt, error, closeToTop },
}: {
  google: NonNullable<ShortsmithReport['google']>
}) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="font-medium text-sm">Close to the top in Google</h3>
      <ErrorNote>
        {error && `Shortsmith could not read Search Console: ${error}`}
      </ErrorNote>
      <p className="text-muted-foreground text-sm">
        {closeToTop.length
          ? 'Improving these articles at position 8 to 20 can bring the most extra visitors.'
          : 'No article is at position 8 to 20 with at least 10 impressions.'}{' '}
        {updatedAt
          ? `Updated ${formatTime(updatedAt)}.`
          : 'The numbers were not read yet. Shortsmith does this once a day.'}
      </p>
      {closeToTop.length > 0 && (
        <Details title={`Show ${formatCount(closeToTop.length, 'article')}`}>
          {closeToTop.map((article) => (
            <li key={article.id}>
              <TextLink href={article.editUrl ?? article.url}>
                {article.title || 'Untitled'}
              </TextLink>
              <span className="block text-muted-foreground">
                {formatArticleSearch(article.google)}
              </span>
            </li>
          ))}
        </Details>
      )}
    </section>
  )
}

function WaitingJobs({
  jobs,
  disabled,
  onCancel,
}: {
  jobs: NonNullable<ShortsmithReport['jobs']>
  disabled: boolean
  onCancel: (id: number) => void
}) {
  if (!jobs.length) return null
  return (
    <Details title={`Show ${formatCount(jobs.length, 'waiting job')}`}>
      {jobs.map(({ id, label }) => (
        <li key={id} className="flex flex-wrap items-center gap-2">
          <span className="wrap-anywhere">{label}</span>
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => onCancel(id)}
          >
            Cancel<span className="sr-only"> {label}</span>
          </Button>
        </li>
      ))}
    </Details>
  )
}

/** For every video at once. */
function allActions(
  { outdated = 0, skipsEdited }: ShortsmithReport,
  onStart: (job: ShortsmithJobInput) => void,
): MenuAction[] {
  const actions = [
    {
      label: 'Test the waiting videos',
      confirm:
        'This uses AI tokens in Shortsmith. The results are only previews.',
      run: () => onStart({ kind: 'run', test: true }),
    },
    {
      label: 'Write missing languages',
      confirm: `For every video with an article. ${COST}`,
      run: () => onStart({ kind: 'complete' }),
    },
  ]
  if (outdated > 0)
    actions.push({
      label: `Update ${formatCount(outdated, 'old article')}`,
      confirm: `They are written again with the newest prompt, which uses AI tokens. The text of live articles is replaced. Their address and status stay.${skipsEdited ? ' Articles you edited by hand are left out.' : ''}`,
      run: () => onStart({ kind: 'refresh' }),
    })
  return actions
}
