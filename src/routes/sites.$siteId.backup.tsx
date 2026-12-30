import { createFileRoute, getRouteApi, useRouter } from '@tanstack/react-router'
import { useCallback } from 'react'
import { api, useAction, useApi } from '@/api'
import { useBackupJob } from '@/backup-job'
import { BackupItem } from '@/components/backup-item'
import { BackupJobCard } from '@/components/backup-job-card'
import { BackupSettingsCard } from '@/components/backup-settings-card'
import { ErrorNote, Page } from '@/components/page'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { ItemGroup } from '@/components/ui/item'
import { Skeleton } from '@/components/ui/skeleton'
import { formatBytes } from '@/format'
import type {
  BackupSettings,
  SiteBackup,
  SiteBackups,
} from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/backup')({
  loader: () => api<BackupSettings>('GET', '/backup-settings'),
  component: Backup,
})
const siteRoute = getRouteApi('/sites/$siteId')

function Backup() {
  const site = siteRoute.useLoaderData()
  const settings = Route.useLoaderData()
  const router = useRouter()
  const path = `/sites/${site.id}`
  const { result, reload } = useApi<SiteBackups>(`${path}/backups`)
  const { job, running, start, cancel } = useBackupJob(
    useCallback(() => reload(), [reload]),
  )
  const { busy, error, run } = useAction()
  const disabled = running || busy !== null

  return (
    <Page
      title="Backup"
      description={site.name}
      actions={
        <Button
          disabled={disabled}
          onClick={() => run('start', () => start(`${path}/backups`))}
        >
          Backup sekarang
        </Button>
      }
    >
      <ErrorNote>{error}</ErrorNote>
      {job && running && job.siteId !== site.id && (
        <p role="status" className="text-muted-foreground text-sm">
          Backup atau pemulihan situs lain sedang berjalan.
        </p>
      )}
      {job?.siteId === site.id && (
        <BackupJobCard job={job} onCancel={() => run('cancel', cancel)} />
      )}
      <Card>
        <CardHeader>
          <CardTitle>Backup tersimpan</CardTitle>
          <CardDescription className="wrap-anywhere">
            File WordPress, tema, plugin, media, dan database.
            {result &&
              'data' in result &&
              ` Di komputer ini tersimpan di ${result.data.folder}.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {!result && (
            <div role="status" aria-label="Memuat daftar backup">
              <Skeleton className="h-24" />
            </div>
          )}
          {result && 'error' in result && <ErrorNote>{result.error}</ErrorNote>}
          {result && 'data' in result && (
            <BackupList
              {...result.data}
              disabled={disabled}
              onRestore={(name, parts) =>
                run('start', () =>
                  start(`${path}/restore-backup`, { name, ...parts }),
                )
              }
              onDelete={(name) =>
                run('delete', async () => {
                  await api('POST', `${path}/delete-backup`, { name })
                  reload()
                })
              }
            />
          )}
        </CardContent>
      </Card>
      <BackupSettingsCard
        settings={settings}
        onSaved={async () => {
          await router.invalidate()
          reload()
        }}
      />
    </Page>
  )
}

function BackupList({
  backups,
  s3Error,
  disabled,
  onRestore,
  onDelete,
}: SiteBackups & {
  disabled: boolean
  onRestore: (
    name: string,
    parts: { files: boolean; database: boolean },
  ) => void
  onDelete: (name: string) => void
}) {
  const size = backups.reduce(
    (sum: number, item: SiteBackup) => sum + item.size,
    0,
  )
  return (
    <>
      <ErrorNote>
        {s3Error && `Backup di S3 tidak bisa dilihat. ${s3Error}`}
      </ErrorNote>
      {backups.length === 0 ? (
        <p className="text-muted-foreground text-sm">Belum ada backup.</p>
      ) : (
        <>
          <ItemGroup>
            {backups.map((backup) => (
              <BackupItem
                key={backup.name}
                backup={backup}
                disabled={disabled}
                onRestore={(parts) => onRestore(backup.name, parts)}
                onDelete={() => onDelete(backup.name)}
              />
            ))}
          </ItemGroup>
          <p className="text-muted-foreground text-sm">
            {backups.length} backup, {formatBytes(size)}.
          </p>
        </>
      )}
    </>
  )
}
