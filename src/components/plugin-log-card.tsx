import { useState } from 'react'
import { api, useAction, useApi } from '@/api'
import { Details } from '@/components/details'
import { Pager, SelectField } from '@/components/list-controls'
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
import { Skeleton } from '@/components/ui/skeleton'
import { formatTime } from '@/format'
import { withQuery } from '@/plugin-list'
import type { PluginLog } from '../../shared/types'

const LEVELS = {
  '': 'All',
  error: 'Errors',
  warning: 'Warnings',
  info: 'Information',
}

/** The log of Turnau or Shortsmith. Loads when it is opened. */
export function PluginLogCard({
  path,
  canClear = false,
}: {
  /** The API route of the plugin. */
  path: string
  canClear?: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Log</CardTitle>
        <CardDescription>
          What the plugin did, and what went wrong.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {open ? (
          <Log path={path} canClear={canClear} />
        ) : (
          <Button
            variant="outline"
            className="self-start"
            onClick={() => setOpen(true)}
          >
            Show log
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function Log({ path, canClear }: { path: string; canClear: boolean }) {
  const [level, setLevel] = useState('')
  const [page, setPage] = useState(1)
  const { result, reload } = useApi<PluginLog>(
    withQuery(`${path}/log`, { level, page }),
  )
  const { busy, error, run } = useAction()
  const clear = () =>
    run('clear', async () => {
      await api('POST', `${path}/clear-log`, {})
      setPage(1)
      reload()
    })

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <SelectField
          label="Level"
          value={level}
          options={LEVELS}
          onChange={(next) => {
            setLevel(next)
            setPage(1)
          }}
        />
        <Button variant="outline" onClick={reload}>
          Reload
        </Button>
        {canClear && (
          <ConfirmButton
            variant="outline"
            disabled={busy !== null}
            title="Clear the log?"
            description="All entries are deleted. This cannot be undone."
            confirmLabel="Clear"
            destructive
            onConfirm={clear}
          >
            Clear log
          </ConfirmButton>
        )}
      </div>
      <ErrorNote>
        {error ?? (result && 'error' in result ? result.error : null)}
      </ErrorNote>
      {!result && (
        <div role="status" aria-label="Loading log">
          <Skeleton className="h-32" />
        </div>
      )}
      {result && 'data' in result && (
        <Entries log={result.data} onPage={setPage} />
      )}
    </>
  )
}

function Entries({
  log,
  onPage,
}: {
  log: PluginLog
  onPage: (page: number) => void
}) {
  if (!log.entries.length)
    return <p className="text-muted-foreground text-sm">Nothing here.</p>
  return (
    <>
      <ul className="flex flex-col gap-4 text-sm">
        {log.entries.map((entry) => (
          <li key={entry.id} className="flex flex-col items-start gap-1">
            <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
              <time dateTime={entry.time}>{formatTime(entry.time)}</time>
              {entry.level !== 'info' && (
                <Badge
                  variant={entry.level === 'error' ? 'destructive' : 'outline'}
                >
                  {entry.level === 'error' ? 'Error' : 'Warning'}
                </Badge>
              )}
              <span className="wrap-anywhere">{entry.subject}</span>
            </span>
            <span className="wrap-anywhere">{entry.message}</span>
            {entry.details && (
              <Details title="Technical details">
                <li>
                  <pre className="wrap-anywhere whitespace-pre-wrap text-xs">
                    {entry.details}
                  </pre>
                </li>
              </Details>
            )}
          </li>
        ))}
      </ul>
      <Pager {...log} noun="line" disabled={false} onPage={onPage} />
    </>
  )
}
