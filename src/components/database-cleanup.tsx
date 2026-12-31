import { useId } from 'react'
import { useAction } from '@/api'
import { SelectionBar } from '@/components/list-controls'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from '@/components/ui/field'
import { type DatabaseWork, describeKind } from '@/database'
import { formatBytes, formatCount, formatNumber } from '@/format'
import { useSelection } from '@/plugin-list'
import type { DatabaseReport } from '../../shared/types'

type Found = DatabaseReport['cleanup'][number]

export const BACKUP_FIRST =
  'WP Manage backs up the database first, unless it did so in the last 15 minutes. When that fails, nothing is deleted.'

/** Everything the plugin considers useless, to delete at once. */
export function DatabaseCleanup({
  cleanup,
  work,
}: {
  cleanup: Found[]
  work: DatabaseWork
}) {
  const selection = useSelection()
  const { busy, error, run } = useAction()
  const found = cleanup.filter(({ count }) => count > 0)
  const chosen = found.filter(({ kind }) => selection.has(kind))
  const total = chosen.reduce((sum, { count }) => sum + count, 0)

  const clean = () =>
    run('clean', async () => {
      await work.start('purge', { kinds: chosen.map(({ kind }) => kind) })
      selection.clear()
    })

  return (
    <CardContent className="flex flex-col gap-4">
      {found.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          There is nothing to clean up.
        </p>
      ) : (
        <>
          <SelectionBar
            label="Select all"
            keys={found.map(({ kind }) => kind)}
            chosen={chosen.map(({ kind }) => kind)}
            onChange={selection.set}
          >
            <ConfirmButton
              size="sm"
              disabled={busy !== null || work.running}
              title={`Clean up ${formatCount(total, 'item')}?`}
              description={`${chosen.map(({ kind, count }) => `${describeKind(kind)}: ${formatNumber(count)}`).join('. ')}. This cannot be undone here. ${BACKUP_FIRST}`}
              confirmLabel="Clean up"
              destructive
              onConfirm={clean}
            >
              Clean up
            </ConfirmButton>
          </SelectionBar>
          <ul className="flex flex-col gap-3">
            {found.map((item) => (
              <li key={item.kind}>
                <FoundItem
                  item={item}
                  checked={selection.has(item.kind)}
                  onChange={(checked) => selection.toggle(item.kind, checked)}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      <ErrorNote>{error}</ErrorNote>
    </CardContent>
  )
}

function FoundItem({
  item: { kind, count, size, keepLast },
  checked,
  onChange,
}: {
  item: Found
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const id = useId()
  return (
    <Field orientation="horizontal">
      <Checkbox id={id} checked={checked} onCheckedChange={onChange} />
      <FieldContent>
        <FieldLabel htmlFor={id}>{describeKind(kind)}</FieldLabel>
        <FieldDescription>
          {formatCount(count, 'item')}, {formatBytes(size)}
          {keepLast &&
            `. The last ${keepLast.value} ${keepLast.type} are kept, as set in the plugin`}
        </FieldDescription>
      </FieldContent>
    </Field>
  )
}
