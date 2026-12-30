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
import type { RestoreResult } from '../../shared/types'

const readBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(new Error('File tidak bisa dibaca.'))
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
        <CardTitle>Backup data aplikasi</CardTitle>
        <CardDescription>
          Daftar situs, percakapan, riwayat, dan pengaturan dalam satu file
          SQLite. Isi situs WordPress tidak termasuk.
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
            Unduh backup
          </a>
          <p className="text-muted-foreground text-sm">
            Password di dalamnya terenkripsi. Untuk memakainya di komputer lain,
            salin juga kunci{' '}
            <code className="wrap-anywhere">~/.config/wp-manage/key</code>, dan
            jangan simpan keduanya di tempat yang sama.
          </p>
        </div>
        <div className="flex flex-col items-start gap-3">
          <Field>
            <FieldLabel htmlFor="restore-file">Pulihkan dari backup</FieldLabel>
            <Input
              ref={input}
              id="restore-file"
              type="file"
              accept=".db,.sqlite,.sqlite3"
              disabled={busy !== null}
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
            <FieldDescription>
              Mengganti semua data sekarang. Data sekarang disimpan dulu di
              folder data/backups.
            </FieldDescription>
          </Field>
          <ConfirmButton
            variant="outline"
            disabled={busy !== null || !file}
            title="Ganti semua data aplikasi?"
            description={`Data sekarang diganti dengan isi ${file?.name}. Situs WordPress tidak berubah.`}
            confirmLabel="Pulihkan"
            destructive
            onConfirm={restore}
          >
            {busy && <Spinner data-icon="inline-start" />}
            {busy ? 'Memulihkan…' : 'Pulihkan'}
          </ConfirmButton>
        </div>
        <div role="status" className="empty:hidden">
          {result && (
            <Alert>
              <AlertTitle>{result.sites} situs dipulihkan</AlertTitle>
              <AlertDescription className="wrap-anywhere">
                {result.lockedSites.length > 0 &&
                  `Password ${result.lockedSites.join(', ')} tidak bisa dibaca karena kuncinya berbeda. Isi lagi di Pengaturan situs. `}
                Data sebelumnya ada di {result.previous}.
              </AlertDescription>
            </Alert>
          )}
        </div>
        <ErrorNote>{error}</ErrorNote>
      </CardContent>
    </Card>
  )
}
