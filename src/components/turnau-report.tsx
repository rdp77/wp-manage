import { type FormEvent, useState } from 'react'
import { api, useAction, usePolling } from '@/api'
import { ArticleItem } from '@/components/article-item'
import { ButtonLink } from '@/components/links'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { PluginActivity, PluginProblem } from '@/components/plugin-state'
import { Stat } from '@/components/stat'
import { Button } from '@/components/ui/button'
import { CardContent, CardFooter } from '@/components/ui/card'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { ItemGroup } from '@/components/ui/item'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { formatCount, formatLimit } from '@/format'
import type {
  PluginReport,
  SiteView,
  TurnauReport,
  TurnauStatus,
} from '../../shared/types'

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

type Result = PluginReport<TurnauReport>

export function TurnauReportView({
  site,
  report,
  onChange,
}: {
  site: SiteView
  report: TurnauReport
  onChange: (result: Result) => void
}) {
  const { current, counts, keywords } = report
  const path = `/sites/${site.id}/turnau`
  const { busy, error, run } = useAction()
  const starting = keywords.find((keyword) => keyword.starting)
  const working = Boolean(current ?? starting)
  usePolling(path, working, onChange)

  const write = (id: number) =>
    run('write', async () => {
      await api('POST', `${path}/write`, { id })
      onChange(await api<Result>('GET', path))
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
        <ErrorNote>{error}</ErrorNote>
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

function AddKeywords({
  path,
  onChange,
}: {
  path: string
  onChange: (result: Result) => void
}) {
  const [keywords, setKeywords] = useState('')
  const [saved, setSaved] = useState('')
  const { busy, error, run } = useAction()

  const add = (queue: boolean) => {
    setSaved('')
    run(queue ? 'queue' : 'idea', async () => {
      const { added, skipped } = await api<{ added: number; skipped: number }>(
        'POST',
        `${path}/keywords`,
        { keywords, queue },
      )
      setKeywords('')
      setSaved(
        `${formatCount(added, 'keyword')} added.${skipped ? ` ${skipped} skipped, because they are too long or too similar to existing ones.` : ''}`,
      )
      onChange(await api<Result>('GET', path))
    })
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    add(true)
  }
  const disabled = busy !== null || !keywords.trim()

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field>
        <FieldLabel htmlFor="turnau-keywords">Add keywords</FieldLabel>
        <Textarea
          id="turnau-keywords"
          value={keywords}
          onChange={(event) => setKeywords(event.target.value)}
          placeholder="online store website | cover the cost and how long it takes"
        />
        <FieldDescription>
          One per line. Add what the article should cover after a |.
        </FieldDescription>
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={disabled}>
          {busy === 'queue' && <Spinner data-icon="inline-start" />}
          Add to queue
        </Button>
        <Button
          variant="outline"
          disabled={disabled}
          onClick={() => add(false)}
        >
          {busy === 'idea' && <Spinner data-icon="inline-start" />}
          Save as ideas
        </Button>
      </div>
      <p role="status" className="text-sm empty:hidden">
        {saved}
      </p>
      <ErrorNote>{error}</ErrorNote>
    </form>
  )
}
