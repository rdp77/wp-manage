import { api, useAction, usePolling } from '@/api'
import { ButtonLink } from '@/components/links'
import { ConfirmButton, ErrorNote } from '@/components/page'
import {
  PluginActivity,
  PluginProblem,
  PluginWarning,
} from '@/components/plugin-state'
import { Stat } from '@/components/stat'
import { SuggestKeywords } from '@/components/turnau-ideas'
import { AddKeywords } from '@/components/turnau-keywords'
import { KeywordList, RESULT } from '@/components/turnau-list'
import { Button } from '@/components/ui/button'
import { CardContent, CardFooter } from '@/components/ui/card'
import { formatCount, formatLimit } from '@/format'
import { usePluginList } from '@/plugin-list'
import type { PluginReport, SiteView, TurnauReport } from '../../shared/types'

export function TurnauReportView({
  site,
  report,
  onChange,
}: {
  site: SiteView
  report: TurnauReport
  onChange: (result: PluginReport<TurnauReport>) => void
}) {
  const {
    current,
    counts,
    keywords,
    ideas,
    recipes,
    cronHoursLate = 0,
  } = report
  const path = `/sites/${site.id}/turnau`
  const list = usePluginList(path, onChange)
  const { busy, error, run } = useAction()
  const starting = keywords.find((keyword) => keyword.starting)
  const working = Boolean(current ?? starting)
  usePolling(list.listPath, working || Boolean(ideas?.running), onChange)

  const post = (action: string) =>
    run(action, async () => {
      await api('POST', `${path}/${action}`, {})
      await list.reload()
    })

  const activity = current
    ? `Writing ${current.keyword}`
    : starting && `Preparing ${starting.keyword}`

  return (
    <>
      <CardContent className="flex flex-col gap-4">
        <PluginProblem plugin="Turnau">{report.problem}</PluginProblem>
        {report.paused && (
          <Button
            variant="outline"
            className="self-start"
            disabled={busy !== null}
            onClick={() => post('resume')}
          >
            I fixed it, continue the queue
          </Button>
        )}
        {report.automatic && cronHoursLate > 0 && (
          <PluginWarning title="Automatic writing has stopped">
            WP-Cron has not run on this site for{' '}
            {formatCount(cronHoursLate, 'hour')}. It runs when someone visits
            the site. If this message stays, set up a cron job at your hosting.
          </PluginWarning>
        )}
        <PluginActivity title={activity ?? null}>
          {current?.step}
        </PluginActivity>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            label="Written today"
            value={formatLimit(report.writtenToday, report.dailyLimit)}
          />
          <Stat label="Queued" value={counts.queued} />
          <Stat label="Ideas" value={counts.idea} />
          <Stat label="Failed" value={counts.failed} />
        </dl>
        <p className="text-muted-foreground text-sm">
          Automatic writing is {report.automatic ? 'on' : 'off'}.{' '}
          {RESULT[report.mode]} Tokens this month:{' '}
          {formatLimit(report.tokens, report.tokenBudget)}.
        </p>
        <AddKeywords
          path={path}
          recipes={recipes ?? []}
          onAdded={list.reload}
        />
        {recipes === undefined && (
          <p className="text-muted-foreground text-sm">
            Update the WP Manage Connector on the "Updates" page to use
            everything on this page: ideas, the calendar, recipes, the log, and
            changing several keywords at once.
          </p>
        )}
        {ideas !== undefined && (
          <SuggestKeywords
            path={path}
            last={ideas}
            blocked={report.problem !== ''}
            onChange={list.reload}
          />
        )}
        <ErrorNote>{error}</ErrorNote>
        {ideas !== undefined && counts.failed > 0 && (
          <ConfirmButton
            variant="outline"
            className="self-start"
            disabled={busy !== null}
            title={`Put ${formatCount(counts.failed, 'failed keyword')} back in the queue?`}
            description={
              report.automatic
                ? `Turnau then writes them by itself, within its daily limit. This uses AI tokens. ${RESULT[report.mode]}`
                : 'Automatic writing is off, so nothing is written until you start each one or turn it on in Turnau.'
            }
            confirmLabel="Retry all"
            onConfirm={() => post('retry')}
          >
            Retry all failed ({counts.failed})
          </ConfirmButton>
        )}
        <KeywordList
          path={path}
          report={report}
          list={list}
          disabled={working || report.problem !== ''}
        />
      </CardContent>
      <CardFooter>
        <ButtonLink href={`${site.url}/wp-admin/admin.php?page=turnau`}>
          Open Turnau
        </ButtonLink>
      </CardFooter>
    </>
  )
}
