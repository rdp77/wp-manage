import { useState } from 'react'
import { api, useAction } from '@/api'
import { TextField } from '@/components/form-fields'
import { SelectField } from '@/components/list-controls'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item'
import { Spinner } from '@/components/ui/spinner'
import { describeFrequency, describeKind } from '@/database'
import { formatTime } from '@/format'
import type { DatabaseReport, DatabaseTask } from '../../shared/types'

/** For an input of the type datetime-local, in the time zone of this computer. */
const toLocal = (seconds: number) => {
  const date = new Date(seconds * 1000)
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}

const DAY = 24 * 60 * 60
const newTask = (): DatabaseTask => ({
  id: '',
  name: 'Weekly cleanup',
  frequency: 'adbc_weekly',
  start: Math.floor(Date.now() / 1000) + DAY,
  active: true,
  kinds: ['revisions', 'auto_drafts', 'spam_comments', 'expired_transients'],
})

/** Cleanups that the plugin runs by itself. */
export function DatabaseScheduleCard({
  path,
  report: { tasks, frequencies, cleanup },
  onSaved,
}: {
  path: string
  report: DatabaseReport
  onSaved: () => Promise<unknown>
}) {
  const [edited, setEdited] = useState<DatabaseTask | null>(null)
  const { busy, error, run } = useAction()
  const post = (route: string, body: object) =>
    run(route, async () => {
      await api('POST', `${path}/${route}`, body)
      await onSaved()
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Automatic cleanup</CardTitle>
        <CardDescription>
          The plugin runs this on the site itself, also when WP Manage is off.
          It makes no backup first.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {tasks.length === 0 && !edited && (
          <p className="text-muted-foreground text-sm">No schedule yet.</p>
        )}
        <ItemGroup>
          {tasks.map((task) => (
            <Item key={task.id} variant="outline" role="listitem">
              <ItemContent className="min-w-48">
                <ItemTitle className="flex-wrap">
                  <span className="wrap-anywhere">{task.name}</span>
                  {!task.active && <Badge variant="outline">Paused</Badge>}
                </ItemTitle>
                <ItemDescription className="line-clamp-none">
                  {describeFrequency(task.frequency)}, from{' '}
                  {formatTime(new Date(task.start * 1000).toISOString())}.{' '}
                  {task.kinds.map(describeKind).join(', ')}.
                </ItemDescription>
              </ItemContent>
              <ItemActions className="flex-wrap">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() =>
                    post('task', { ...task, active: !task.active })
                  }
                >
                  {task.active ? 'Pause' : 'Continue'}
                  <span className="sr-only"> {task.name}</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEdited(task)}
                >
                  Edit<span className="sr-only"> {task.name}</span>
                </Button>
                <ConfirmButton
                  variant="ghost"
                  size="sm"
                  disabled={busy !== null}
                  title={`Delete "${task.name}"?`}
                  description="This cleanup no longer runs by itself."
                  confirmLabel="Delete"
                  destructive
                  onConfirm={() => post('delete-task', { id: task.id })}
                >
                  Delete<span className="sr-only"> {task.name}</span>
                </ConfirmButton>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
        <ErrorNote>{error}</ErrorNote>
        {edited ? (
          <TaskForm
            key={edited.id}
            path={path}
            task={edited}
            frequencies={frequencies}
            kinds={cleanup.map(({ kind }) => kind)}
            onCancel={() => setEdited(null)}
            onSaved={async () => {
              await onSaved()
              setEdited(null)
            }}
          />
        ) : (
          <Button
            variant="outline"
            className="self-start"
            onClick={() => setEdited(newTask())}
          >
            New schedule
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function TaskForm({
  path,
  task,
  frequencies,
  kinds,
  onCancel,
  onSaved,
}: {
  path: string
  task: DatabaseTask
  frequencies: string[]
  kinds: string[]
  onCancel: () => void
  onSaved: () => Promise<unknown>
}) {
  const [draft, setDraft] = useState(task)
  const [start, setStart] = useState(toLocal(task.start))
  const { busy, error, run } = useAction()
  const change = (part: Partial<DatabaseTask>) =>
    setDraft({ ...draft, ...part })

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        run('save', async () => {
          await api('POST', `${path}/task`, {
            ...draft,
            start: Math.floor(new Date(start).getTime() / 1000),
          })
          await onSaved()
        })
      }}
    >
      <FieldGroup>
        <TextField
          label="Name"
          required
          maxLength={200}
          value={draft.name}
          onChange={(event) => change({ name: event.target.value })}
        />
        <div className="flex flex-wrap gap-4">
          <SelectField
            label="How often"
            value={draft.frequency}
            options={Object.fromEntries(
              frequencies.map((name) => [name, describeFrequency(name)]),
            )}
            onChange={(frequency) => change({ frequency })}
          />
          <div>
            <TextField
              label="First run"
              type="datetime-local"
              required
              value={start}
              onChange={(event) => setStart(event.target.value)}
            />
          </div>
        </div>
        <FieldSet>
          <FieldLegend variant="label">What to clean</FieldLegend>
          <div className="grid gap-3 sm:grid-cols-2">
            {kinds.map((kind) => (
              <Field key={kind} orientation="horizontal">
                <Checkbox
                  id={`task-${kind}`}
                  checked={draft.kinds.includes(kind)}
                  onCheckedChange={(checked) =>
                    change({
                      kinds: checked
                        ? [...draft.kinds, kind]
                        : draft.kinds.filter((name) => name !== kind),
                    })
                  }
                />
                <FieldLabel htmlFor={`task-${kind}`}>
                  {describeKind(kind)}
                </FieldLabel>
              </Field>
            ))}
          </div>
        </FieldSet>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy !== null || !draft.kinds.length}>
            {busy && <Spinner data-icon="inline-start" />}
            Save schedule
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </FieldGroup>
    </form>
  )
}
