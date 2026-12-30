import { ErrorNote } from '@/components/page'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Spinner } from '@/components/ui/spinner'
import { formatBytes, formatTime } from '@/format'
import type { BackupJob } from '../../shared/types'

/** How far a backup or restore is, or how the last one ended. */
export function BackupJobCard({
  job,
  onCancel,
}: {
  job: BackupJob
  onCancel: () => void
}) {
  return job.finishedAt ? (
    <FinishedJob job={job} finishedAt={job.finishedAt} />
  ) : (
    <RunningJob job={job} onCancel={onCancel} />
  )
}

function FinishedJob({
  job: { kind, error, notes },
  finishedAt,
}: {
  job: BackupJob
  finishedAt: string
}) {
  const name = kind === 'backup' ? 'Backup' : 'Pemulihan'
  if (error)
    return (
      <ErrorNote>
        {name} {formatTime(finishedAt)}: {error}
      </ErrorNote>
    )
  return (
    <Alert>
      <AlertTitle>
        {name} selesai {formatTime(finishedAt)}
      </AlertTitle>
      {notes.length > 0 && (
        <AlertDescription className="wrap-anywhere">
          {notes.join(' ')}
        </AlertDescription>
      )}
    </Alert>
  )
}

function RunningJob({
  job: { kind, step, doneBytes, totalBytes, canCancel },
  onCancel,
}: {
  job: BackupJob
  onCancel: () => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Spinner />
          {kind === 'backup' ? 'Membuat backup' : 'Memulihkan situs'}
        </CardTitle>
        <CardDescription>
          Tetap berjalan walau halaman ini ditutup, selama aplikasinya menyala.
        </CardDescription>
        {canCancel && (
          <CardAction>
            <Button variant="outline" size="sm" onClick={onCancel}>
              Batalkan
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {totalBytes > 0 && (
          <Progress aria-label={step} value={doneBytes} max={totalBytes} />
        )}
        <p role="status" className="text-muted-foreground text-sm">
          {step}
          {doneBytes > 0 && `, ${formatBytes(doneBytes)}`}
          {totalBytes > 0 && ` dari ${formatBytes(totalBytes)}`}
        </p>
      </CardContent>
    </Card>
  )
}
