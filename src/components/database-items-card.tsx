import { useAction, useApi } from '@/api'
import { BACKUP_FIRST } from '@/components/database-cleanup'
import {
  Pager,
  SearchField,
  SelectField,
  SelectionBar,
} from '@/components/list-controls'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item'
import { Skeleton } from '@/components/ui/skeleton'
import { type DatabaseWork, describeKind } from '@/database'
import { formatBytes, formatCount, formatNumber, formatTime } from '@/format'
import { useSelection, withQuery } from '@/plugin-list'
import type { DatabaseItem, DatabaseItems } from '../../shared/types'

const KINDS: Record<string, string> = {
  tables: 'Tables',
  options: 'Options',
  transients: 'Transients',
  posts_meta: 'Post meta',
  users_meta: 'User meta',
  post_types: 'Post types',
  cron_jobs: 'Cron jobs',
}

const FILTERS: Record<string, Record<string, string>> = {
  tables: { 'to-optimize': 'To optimize', 'to-repair': 'To repair' },
  options: { autoload: 'Loaded on every page' },
  transients: { expired: 'Expired', autoload: 'Loaded on every page' },
  posts_meta: { unused: 'Without a post', duplicated: 'Duplicate' },
  users_meta: { unused: 'Without a user', duplicated: 'Duplicate' },
  cron_jobs: { 'no-action': 'Does nothing' },
}

type Action = {
  key: string
  label: string
  /** What the user should know first. */
  warning: string
  destructive?: boolean
}

const OPTIMIZE = {
  key: 'optimize',
  label: 'Optimize',
  warning: 'No data changes. A large table can be locked for a while.',
}
const REPAIR = {
  key: 'repair',
  label: 'Repair',
  warning: 'Only tables of the types MyISAM, Aria and Archive can be repaired.',
}
const EMPTY = {
  key: 'empty',
  label: 'Empty',
  warning: `All rows are deleted, the table stays. ${BACKUP_FIRST}`,
  destructive: true,
}
const AUTOLOAD = [
  {
    key: 'autoload-off',
    label: 'Do not autoload',
    warning:
      'WordPress then loads them only when they are needed. This can be turned on again.',
  },
  {
    key: 'autoload-on',
    label: 'Autoload',
    warning: 'WordPress then loads them on every page.',
  },
]
const remove = (what: string): Action => ({
  key: 'delete',
  label: 'Delete',
  warning: `${what} ${BACKUP_FIRST}`,
  destructive: true,
})

const ACTIONS: Record<string, Action[]> = {
  tables: [
    OPTIMIZE,
    REPAIR,
    EMPTY,
    remove('A plugin that still uses such a table stops working.'),
  ],
  options: [
    ...AUTOLOAD,
    remove('A plugin or theme that still uses them loses its settings.'),
  ],
  transients: [...AUTOLOAD, remove('Plugins make them again when needed.')],
  post_types: [
    remove('All posts of these types are deleted, not just the type.'),
  ],
  cron_jobs: [remove('A plugin that is active may plan them again.')],
}
const DELETE_ONLY = [remove('This cannot be undone here.')]

const START = { filter: '', search: '', sort: 'size', page: 1 }
export const FIRST_VIEW = { kind: 'tables', ...START }

/** Looks through the database, and changes the chosen items. */
export function DatabaseItemsCard({
  path,
  cleanupKinds,
  canSearch,
  work,
  view,
  onView,
}: {
  path: string
  /** Kinds of the general cleanup that have items. */
  cleanupKinds: string[]
  canSearch: boolean
  work: DatabaseWork
  /** Which items are shown. Kept by the page, which loads everything again after a cleanup. */
  view: typeof FIRST_VIEW
  onView: (view: typeof FIRST_VIEW) => void
}) {
  const { kind, ...query } = view
  const { result, reload } = useApi<DatabaseItems>(
    withQuery(`${path}/items`, view),
  )
  const show = (change: Partial<typeof START>) =>
    onView({ ...view, page: 1, ...change })
  const kinds = {
    ...KINDS,
    ...Object.fromEntries(
      cleanupKinds.map((name) => [name, `Cleanup: ${describeKind(name)}`]),
    ),
    // Stays in the list when a cleanup has just emptied it.
    ...(!(kind in KINDS) && { [kind]: `Cleanup: ${describeKind(kind)}` }),
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Database content</CardTitle>
        <CardDescription>
          Look at single items and delete what you do not need. When in doubt,
          leave it. What belongs to WordPress itself cannot be deleted here.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <SelectField
            label="Show"
            value={kind}
            options={kinds}
            onChange={(next) => onView({ ...START, kind: next })}
          />
          {FILTERS[kind] && (
            <SelectField
              label="Filter"
              value={query.filter}
              options={{ '': 'All', ...FILTERS[kind] }}
              onChange={(filter) => show({ filter })}
            />
          )}
          <SelectField
            label="Order"
            value={query.sort}
            options={{ size: 'Largest first', name: 'Name' }}
            onChange={(sort) => show({ sort })}
          />
          {canSearch && (
            <SearchField
              key={kind}
              value={query.search}
              onSearch={(search) => show({ search })}
            />
          )}
        </div>
        {!result && (
          <div role="status" aria-label="Loading items">
            <Skeleton className="h-64" />
          </div>
        )}
        {result && 'error' in result && (
          <ErrorNote onRetry={reload}>{result.error}</ErrorNote>
        )}
        {result && 'data' in result && (
          <ItemList
            kind={kind}
            list={result.data}
            work={work}
            onPage={(page) => show({ page })}
          />
        )}
      </CardContent>
    </Card>
  )
}

const keyOf = ({ key }: DatabaseItem) => JSON.stringify(key)

function ItemList({
  kind,
  list,
  work,
  onPage,
}: {
  kind: string
  list: DatabaseItems
  work: DatabaseWork
  onPage: (page: number) => void
}) {
  const selection = useSelection()
  const { busy, error, run } = useAction()
  // Tables of WordPress can be optimized, so they can be chosen too.
  const open = list.items.filter(
    ({ isProtected }) => kind === 'tables' || !isProtected,
  )
  const chosen = open.filter((item) => selection.has(keyOf(item)))
  const isAllowed = ({ destructive }: Action) =>
    !destructive || chosen.every(({ isProtected }) => !isProtected)

  const act = (action: string) =>
    run(action, async () => {
      await work.start('action', {
        kind,
        action,
        items: chosen.map(({ key }) => key),
      })
      selection.clear()
    })

  if (!list.items.length)
    return <p className="text-muted-foreground text-sm">Nothing here.</p>
  return (
    <>
      <SelectionBar
        keys={open.map(keyOf)}
        chosen={chosen.map(keyOf)}
        onChange={selection.set}
      >
        {(ACTIONS[kind] ?? DELETE_ONLY).filter(isAllowed).map((action) => (
          <ConfirmButton
            key={action.key}
            variant="outline"
            size="sm"
            disabled={busy !== null || work.running}
            title={`${action.label}: ${formatCount(chosen.length, 'item')}?`}
            description={`${names(chosen)}. ${action.warning}`}
            confirmLabel={action.label}
            destructive={action.destructive}
            onConfirm={() => act(action.key)}
          >
            {action.label}
          </ConfirmButton>
        ))}
      </SelectionBar>
      <ErrorNote>{error}</ErrorNote>
      <ItemGroup>
        {list.items.map((item) => (
          <Item key={keyOf(item)} variant="outline" role="listitem">
            <Checkbox
              aria-label={`Select ${item.name}`}
              disabled={!open.includes(item)}
              checked={selection.has(keyOf(item))}
              onCheckedChange={(checked) =>
                selection.toggle(keyOf(item), checked)
              }
            />
            <ItemContent className="min-w-0">
              <ItemTitle className="flex-wrap">
                <span className="wrap-anywhere">{item.name}</span>
                {item.isProtected && <Badge variant="outline">WordPress</Badge>}
              </ItemTitle>
              <ItemDescription>{describeItem(item)}</ItemDescription>
            </ItemContent>
          </Item>
        ))}
      </ItemGroup>
      <Pager {...list} noun="item" disabled={false} onPage={onPage} />
    </>
  )
}

const NAMED = 10
const names = (items: DatabaseItem[]) =>
  items
    .slice(0, NAMED)
    .map(({ name }) => name)
    .join(', ') +
  (items.length > NAMED ? ` and ${items.length - NAMED} more` : '')

const describeItem = (item: DatabaseItem) =>
  [
    item.size !== null && formatBytes(item.size),
    item.rows !== null && `about ${formatCount(item.rows, 'row')}`,
    item.overhead && `${formatBytes(item.overhead)} can be freed`,
    item.posts !== null && `${formatNumber(item.posts)} posts`,
    /^(yes|on|auto|auto-on)$/.test(item.autoload ?? '') &&
      'loaded on every page',
    item.isExpired && 'expired',
    item.nextRun !== null &&
      `next run ${formatTime(new Date(item.nextRun * 1000).toISOString())}`,
    item.hasNoAction && 'does nothing',
  ]
    .filter(Boolean)
    .join(', ')
