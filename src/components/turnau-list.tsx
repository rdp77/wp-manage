import { api, useAction } from '@/api'
import { ArticleItem } from '@/components/article-item'
import {
  Pager,
  SearchField,
  SelectField,
  SelectionBar,
} from '@/components/list-controls'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ItemGroup } from '@/components/ui/item'
import { formatCount } from '@/format'
import { type usePluginList, useSelection } from '@/plugin-list'
import type {
  TurnauKeyword,
  TurnauReport,
  TurnauStatus,
} from '../../shared/types'

export const RESULT: Record<TurnauReport['mode'], string> = {
  draft: 'Articles are saved as drafts.',
  schedule: 'Articles are scheduled.',
  publish: 'Articles go live at once.',
}

const STATUS: Record<TurnauStatus, string> = {
  idea: 'Idea',
  queued: 'Queued',
  processing: 'Writing',
  done: 'Done',
  failed: 'Failed',
  duplicate: 'A similar article exists',
}

/** The keywords with their articles, and what can be done with them. */
export function KeywordList({
  path,
  report,
  list,
  disabled,
}: {
  path: string
  report: TurnauReport
  list: ReturnType<typeof usePluginList>
  /** Turnau cannot write now. */
  disabled: boolean
}) {
  const { keywords, recipes } = report
  const selection = useSelection()
  const { busy, error, run } = useAction()
  const canManage = recipes !== undefined
  const chosen = keywords.filter(({ id }) => selection.has(String(id)))

  const write = (id: number, forced: boolean) =>
    run('write', async () => {
      await api('POST', `${path}/write`, { id, forced })
      await list.reload()
    })
  const change = (action: 'queue' | 'unqueue' | 'delete') =>
    run(action, async () => {
      await api('POST', `${path}/bulk`, {
        action,
        ids: chosen.map(({ id }) => id),
      })
      selection.clear()
      await list.reload()
    })
  const show = (query: Parameters<typeof list.show>[0]) => {
    selection.clear()
    list.show(query)
  }

  return (
    <>
      {canManage && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <SelectField
              label="Status"
              value={list.query.status}
              options={{ '': 'All', ...STATUS }}
              onChange={(status) => show({ status })}
            />
            <SearchField
              value={list.query.search}
              onSearch={(search) => show({ search })}
            />
          </div>
          <SelectionBar
            keys={keywords.map(({ id }) => String(id))}
            chosen={chosen.map(({ id }) => String(id))}
            onChange={selection.set}
          >
            <Button
              variant="outline"
              size="sm"
              disabled={busy !== null}
              onClick={() => change('queue')}
            >
              Add to queue
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy !== null}
              onClick={() => change('unqueue')}
            >
              Remove from queue
            </Button>
            <ConfirmButton
              variant="outline"
              size="sm"
              disabled={busy !== null}
              title={`Delete ${formatCount(chosen.length, 'keyword')}?`}
              description="They are removed from the list. Their articles stay."
              confirmLabel="Delete"
              destructive
              onConfirm={() => change('delete')}
            >
              Delete
            </ConfirmButton>
          </SelectionBar>
        </>
      )}
      <ErrorNote>{error ?? list.error}</ErrorNote>
      {keywords.length === 0 && (
        <p className="text-muted-foreground text-sm">
          {list.query.status || list.query.search
            ? 'No keyword matches.'
            : 'No keywords yet.'}
        </p>
      )}
      <ItemGroup aria-busy={list.loading}>
        {keywords.map((item) => (
          <ArticleItem
            key={item.id}
            title={item.keyword}
            status={STATUS[item.status]}
            failed={item.status === 'failed'}
            message={describe(item, report)}
            articles={item.article ? [item.article] : []}
            select={
              canManage && (
                <Checkbox
                  aria-label={`Select ${item.keyword}`}
                  checked={selection.has(String(item.id))}
                  onCheckedChange={(checked) =>
                    selection.toggle(String(item.id), checked)
                  }
                />
              )
            }
            action={
              item.canWrite && (
                <WriteButton
                  keyword={item}
                  result={RESULT[report.mode]}
                  // Older connectors cannot force it.
                  forced={canManage && item.status === 'duplicate'}
                  disabled={disabled || busy !== null}
                  onWrite={write}
                />
              )
            }
          />
        ))}
      </ItemGroup>
      <Pager
        page={report.page ?? 1}
        pages={report.pages ?? 1}
        total={report.total ?? 0}
        noun="keyword"
        disabled={list.loading}
        onPage={(page) => show({ page })}
      />
    </>
  )
}

/** What the article should cover, its recipe, what it cost, and what happened. */
function describe(
  { angle, recipe, message, tokens = 0 }: TurnauKeyword,
  { recipes = [] }: TurnauReport,
) {
  const name = recipes.find(({ id }) => id === recipe)?.name
  return [
    angle,
    name && `Recipe: ${name}`,
    tokens > 0 && formatCount(tokens, 'token'),
    message,
  ]
    .filter(Boolean)
    .join(' · ')
}

function WriteButton({
  keyword: { id, keyword },
  result,
  forced,
  disabled,
  onWrite,
}: {
  keyword: TurnauKeyword
  result: string
  forced: boolean
  disabled: boolean
  onWrite: (id: number, forced: boolean) => void
}) {
  return (
    <ConfirmButton
      variant="outline"
      size="sm"
      disabled={disabled}
      title={`Write an article about "${keyword}"?`}
      description={`This uses AI tokens in Turnau. ${result}${forced ? ' A similar article exists already, so the two may compete in Google.' : ''}`}
      confirmLabel="Write"
      onConfirm={() => onWrite(id, forced)}
    >
      {forced ? 'Write anyway' : 'Write'}
      <span className="sr-only"> {keyword}</span>
    </ConfirmButton>
  )
}
