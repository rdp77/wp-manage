import type { ReactNode } from 'react'
import { api, useAction, useApi, usePolling } from '@/api'
import { GoogleNotice } from '@/components/google-notice'
import { ErrorNote } from '@/components/page'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { formatTime } from '@/format'
import type { CheckResult, SiteCheck, SiteView } from '../../shared/types'

/** A check of the whole site that runs in the server, and its last complete report. */
export function SiteCheckCard<T>({
  site,
  name,
  title,
  description,
  feature,
  unit,
  button,
  empty,
  children,
}: {
  site: SiteView
  name: 'index' | 'links' | 'speed'
  title: string
  description: string
  /** What the site cannot do when it lacks something, such as "the index status". */
  feature: string
  /** What is counted while it runs, such as "pages". */
  unit: string
  button: string
  /** Shown before the first report. */
  empty: string
  children: (report: T | null, running: boolean) => ReactNode
}) {
  const path = `/sites/${site.id}/checks/${name}`
  const { result, reload, setData } = useApi<CheckResult<T>>(path)
  const { busy, error, run } = useAction()
  const status = result && 'data' in result ? result.data : null
  const check = status?.check ?? null
  const running = check?.running ?? false
  usePolling(path, running, setData)

  const start = () =>
    run('start', async () =>
      setData(await api<CheckResult<T>>('POST', path, {})),
    )

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {description} Checked once a week while the app runs.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!result && (
          <div role="status" aria-label={`Loading ${feature}`}>
            <Skeleton className="h-24" />
          </div>
        )}
        {result && 'error' in result && (
          <ErrorNote onRetry={reload}>{result.error}</ErrorNote>
        )}
        {check && (
          <CheckState
            site={site}
            check={check}
            feature={feature}
            unit={unit}
            onRetry={start}
          />
        )}
        {status && !status.report && !running && !check?.missing && (
          <p className="text-muted-foreground text-sm">{empty}</p>
        )}
        {status && children(status.report, running)}
        <ErrorNote>{error}</ErrorNote>
      </CardContent>
      <CardFooter className="flex-wrap gap-3">
        <Button disabled={busy !== null || running || !status} onClick={start}>
          {running && <Spinner data-icon="inline-start" />}
          {running ? 'Checking…' : button}
        </Button>
        {status?.checkedAt && (
          <span className="text-muted-foreground text-sm">
            Last result: {formatTime(status.checkedAt)}
          </span>
        )}
      </CardFooter>
    </Card>
  )
}

/** How far the check is, or why it stopped. */
function CheckState({
  site,
  check: { running, checked, total, missing, error },
  feature,
  unit,
  onRetry,
}: {
  site: SiteView
  check: SiteCheck
  feature: string
  unit: string
  onRetry: () => void
}) {
  if (missing)
    return (
      <GoogleNotice
        site={site}
        missing={missing}
        feature={feature}
        onRetry={onRetry}
      />
    )
  if (error) return <ErrorNote>{error}</ErrorNote>
  if (!running) return null
  return (
    <div role="status" className="flex flex-col gap-2">
      <Progress
        aria-label={`Checked ${unit}`}
        value={checked}
        max={total ?? 1}
      />
      <p className="text-muted-foreground text-sm">
        {checked} of {total ?? '…'} {unit}. Goes on when you close this page.
      </p>
    </div>
  )
}
