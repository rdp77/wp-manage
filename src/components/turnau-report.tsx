import { api, useAction, usePolling } from '@/api'
import { ArticleItem } from '@/components/article-item'
import { ButtonLink } from '@/components/links'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { PluginActivity, PluginProblem } from '@/components/plugin-state'
import { Stat } from '@/components/stat'
import { SuggestKeywords } from '@/components/turnau-ideas'
import { AddKeywords, type TurnauChange } from '@/components/turnau-keywords'
import { CardContent, CardFooter } from '@/components/ui/card'
import { ItemGroup } from '@/components/ui/item'
import { formatCount, formatLimit } from '@/format'
import type { SiteView, TurnauReport, TurnauStatus } from '../../shared/types'

const STATUS: Record<TurnauStatus, string> = {
  idea: 'Idea',
  queued: 'Queued',
  processing: 'Writing',
  done: 'Done',
  failed: 'Failed',
  duplicate: 'A similar article exists',
}

const RESULT: Record<TurnauReport['mode'], string> = {
  draft: 'Articles are saved as drafts.',
  schedule: 'Articles are scheduled.',
  publish: 'Articles go live at once.',
}

export function TurnauReportView({
  site,
  report,
  onChange,
}: {
  site: SiteView
  report: TurnauReport
  onChange: TurnauChange
}) {
  const { current, counts, keywords, ideas } = report
  const path = `/sites/${site.id}/turnau`
  const { busy, error, run } = useAction()
  const starting = keywords.find((keyword) => keyword.starting)
  const working = Boolean(current ?? starting)
  usePolling(path, working || Boolean(ideas?.running), onChange)

  const write = (id: number) =>
    run('write', async () => {
      await api('POST', `${path}/write`, { id })
      onChange(await api('GET', path))
    })

  const retry = () =>
    run('retry', async () => {
      await api('POST', `${path}/retry`, {})
      onChange(await api('GET', path))
    })

  const activity = current
    ? `Writing ${current.keyword}`
    : starting && `Preparing ${starting.keyword}`

  return (
    <>
      <CardContent className="flex flex-col gap-4">
        <PluginProblem plugin="Turnau">{report.problem}</PluginProblem>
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
        <AddKeywords path={path} onChange={onChange} />
        {ideas === undefined ? (
          <p className="text-muted-foreground text-sm">
            Update the WP Manage Connector to 1.11.0 on the "Updates" page to
            suggest keywords, retry all failed ones, and see the calendar.
          </p>
        ) : (
          <SuggestKeywords
            path={path}
            last={ideas}
            blocked={report.problem !== ''}
            onChange={onChange}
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
            onConfirm={retry}
          >
            Retry all failed ({counts.failed})
          </ConfirmButton>
        )}
        {keywords.length === 0 && (
          <p className="text-muted-foreground text-sm">No keywords yet.</p>
        )}
        <ItemGroup>
          {keywords.map((item) => (
            <ArticleItem
              key={item.id}
              title={item.keyword}
              status={STATUS[item.status]}
              failed={item.status === 'failed'}
              message={item.message}
              articles={item.article ? [item.article] : []}
              action={
                item.canWrite && (
                  <ConfirmButton
                    variant="outline"
                    size="sm"
                    disabled={busy !== null || working || report.problem !== ''}
                    title={`Write an article about "${item.keyword}"?`}
                    description={`This uses AI tokens in Turnau. ${RESULT[report.mode]}`}
                    confirmLabel="Write"
                    onConfirm={() => write(item.id)}
                  >
                    Write<span className="sr-only"> {item.keyword}</span>
                  </ConfirmButton>
                )
              }
            />
          ))}
        </ItemGroup>
      </CardContent>
      <CardFooter>
        <ButtonLink href={`${site.url}/wp-admin/admin.php?page=turnau`}>
          Open Turnau
        </ButtonLink>
      </CardFooter>
    </>
  )
}
