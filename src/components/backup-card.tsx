import { cn } from 'cn'
import { DownloadIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { api, useAction } from '@/api'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { formatCount } from '@/format'
import type { RestoreResult } from '../../shared/types'

const readBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(new Error('The file cannot be read.'))
    reader.readAsDataURL(file)
  })

/** Saves and restores the data of this app, not of the sites. */
export function BackupCard({ onRestored }: { onRestored: () => unknown }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<RestoreResult | null>(null)
  const { busy, error, run } = useAction()

  const restore = () =>
    run('restore', async () => {
      setResult(null)
      if (!file) return
      setResult(
        await api<RestoreResult>('POST', '/restore', {
          file: await readBase64(file),
        }),
      )
      setFile(null)
      if (input.current) input.current.value = ''
      await onRestored()
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle>App data backup</CardTitle>
        <CardDescription>
          The sites, conversations, history and settings in one SQLite file. The
          content of the WordPress sites is not included.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="flex flex-col items-start gap-2">
          <a
            href="/api/backup.db"
            download
            className={cn(buttonVariants({ variant: 'outline' }))}
          >
            <DownloadIcon data-icon="inline-start" />
            Download backup
          </a>
          <p className="text-muted-foreground text-sm">
            The passwords in it are encrypted. To use it on another computer,
            also copy the key{' '}
            <code className="wrap-anywhere">~/.config/wp-manage/key</code>, and
            do not keep both in the same place.
          </p>
        </div>
        <div className="flex flex-col items-start gap-3">
          <Field>
            <FieldLabel htmlFor="restore-file">
              Restore from a backup
            </FieldLabel>
            <Input
              ref={input}
              id="restore-file"
              type="file"
              accept=".db,.sqlite,.sqlite3"
              disabled={busy !== null}
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
            <FieldDescription>
              Replaces all present data, which is first saved in the
              data/backups folder.
            </FieldDescription>
          </Field>
          <ConfirmButton
            variant="outline"
            disabled={busy !== null || !file}
            title="Replace all app data?"
            description={`The present data is replaced with the content of ${file?.name}. The WordPress sites do not change.`}
            confirmLabel="Restore"
            destructive
            onConfirm={restore}
          >
            {busy && <Spinner data-icon="inline-start" />}
            {busy ? 'Restoring…' : 'Restore'}
          </ConfirmButton>
        </div>
        <div role="status" className="empty:hidden">
          {result && (
            <Alert>
              <AlertTitle>
                {formatCount(result.sites, 'site')} restored
              </AlertTitle>
              <AlertDescription className="wrap-anywhere">
                {result.lockedSites.length > 0 &&
                  `The password of ${result.lockedSites.join(', ')} cannot be read because the key is different. Enter it again in the settings of the site. `}
                The earlier data is in {result.previous}.
              </AlertDescription>
            </Alert>
          )}
        </div>
        <ErrorNote>{error}</ErrorNote>
      </CardContent>
    </Card>
  )
}
