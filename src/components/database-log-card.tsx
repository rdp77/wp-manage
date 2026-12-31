import { useState } from 'react'
import { api, useAction, useApi } from '@/api'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

/** The log of Advanced Database Cleaner, which is one text. */
export function DatabaseLogCard({ path }: { path: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Log</CardTitle>
        <CardDescription>What went wrong in the plugin.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-4">
        {open ? (
          <Log path={path} />
        ) : (
          <Button variant="outline" onClick={() => setOpen(true)}>
            Show log
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function Log({ path }: { path: string }) {
  const { result, reload } = useApi<{ content: string }>(`${path}/log`)
  const { busy, error, run } = useAction()
  if (!result)
    return (
      <div role="status" aria-label="Loading log" className="w-full">
        <Skeleton className="h-24" />
      </div>
    )
  if ('error' in result)
    return <ErrorNote onRetry={reload}>{result.error}</ErrorNote>
  if (!result.data.content.trim())
    return <p className="text-muted-foreground text-sm">The log is empty.</p>
  return (
    <>
      <pre className="wrap-anywhere max-h-96 w-full overflow-y-auto whitespace-pre-wrap text-xs">
        {result.data.content}
      </pre>
      <ErrorNote>{error}</ErrorNote>
      <ConfirmButton
        variant="outline"
        disabled={busy !== null}
        title="Clear the log?"
        description="All entries are deleted. This cannot be undone."
        confirmLabel="Clear"
        destructive
        onConfirm={() =>
          run('clear', async () => {
            await api('POST', `${path}/clear-log`, {})
            reload()
          })
        }
      >
        Clear log
      </ConfirmButton>
    </>
  )
}
