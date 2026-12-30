import { createFileRoute, getRouteApi, useRouter } from '@tanstack/react-router'
import { RefreshCwIcon } from 'lucide-react'
import { useCallback } from 'react'
import { api, useAction } from '@/api'
import { ConfirmButton, ErrorNote, Page } from '@/components/page'
import { PluginItem } from '@/components/plugin-item'
import { ConnectorNotice } from '@/components/setup-notice'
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
import { ItemGroup } from '@/components/ui/item'
import { Spinner } from '@/components/ui/spinner'
import { formatTime } from '@/format'
import { countUpdates, updatablePlugins } from '@/site-status'
import { BACKUP, describeUpdates, useUpdateJob } from '@/updates'
import type { SiteStatus, UpdateItem } from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/updates')({
  loader: ({ params }) =>
    api<SiteStatus | null>('GET', `/sites/${params.siteId}/status`),
  component: Updates,
})
const siteRoute = getRouteApi('/sites/$siteId')

function Updates() {
  const status = Route.useLoaderData()
  return status ? <UpdateList status={status} /> : <ConnectorMissing />
}

function ConnectorMissing() {
  const site = siteRoute.useLoaderData()
  const router = useRouter()
  return (
    <Page title="Update" description={site.name}>
      <ConnectorNotice
        feature="update WordPress dan plugin"
        onRetry={() => router.invalidate()}
      />
    </Page>
  )
}

function describeJob(item?: UpdateItem) {
  if (!item) return 'Mengupdate situs lain'
  return item.step ? `Mengupdate ${item.step}` : 'Menyiapkan update'
}

function UpdateList({ status }: { status: SiteStatus }) {
  const { core, php, plugins } = status
  const site = siteRoute.useLoaderData()
  const router = useRouter()
  const { busy, error, run } = useAction()
  const reload = useCallback(() => router.invalidate(), [router])
  const { job, running, start } = useUpdateJob(reload)
  const item = job?.items.find(({ siteId }) => siteId === site.id)
  const disabled = busy !== null || running

  const updatable = updatablePlugins(status)
  const sorted = plugins.toSorted(
    (a, b) => Number(!a.newVersion) - Number(!b.newVersion),
  )

  /** Reloads the status even after a failure: part of the work may be done. */
  const act = (label: string, action: () => Promise<unknown>) =>
    run(label, () => action().finally(() => router.invalidate()))

  const post = (path: string, body = {}) =>
    api('POST', `/sites/${site.id}/${path}`, body)

  const everything = describeUpdates(status)

  return (
    <Page
      title="Update"
      description={site.name}
      actions={
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={disabled}
            onClick={() =>
              act('Mengecek update', () =>
                api('GET', `/sites/${site.id}/status?refresh=1`),
              )
            }
          >
            <RefreshCwIcon data-icon="inline-start" />
            Cek update
          </Button>
          {countUpdates(status) > 1 && (
            <ConfirmButton
              disabled={disabled}
              title={`Update ${everything}?`}
              description={BACKUP}
              confirmLabel="Update semua"
              onConfirm={() => run('Memulai update', () => start([site.id]))}
            >
              Update semua
            </ConfirmButton>
          )}
        </div>
      }
    >
      <div role="status" className="empty:hidden">
        {(busy || running) && (
          <Alert>
            <Spinner />
            <AlertTitle>{busy ?? describeJob(item)}…</AlertTitle>
            <AlertDescription>
              Tetap berjalan walau halaman ini ditutup, selama aplikasinya
              menyala.
            </AlertDescription>
          </Alert>
        )}
      </div>
      {job?.finishedAt && item?.error && (
        <ErrorNote>
          Update {formatTime(job.finishedAt)}: {item.error}
        </ErrorNote>
      )}
      <ErrorNote>{error}</ErrorNote>

      <Card>
        <CardHeader>
          <CardTitle>WordPress {core.version}</CardTitle>
          <CardDescription>
            {core.newVersion
              ? `Versi ${core.newVersion} tersedia.`
              : 'Sudah versi terbaru.'}{' '}
            PHP {php}.
          </CardDescription>
          <CardAction className="flex flex-wrap justify-end gap-2">
            {core.databaseOutdated && (
              <Button
                variant="outline"
                disabled={disabled}
                onClick={() =>
                  act('Mengupgrade database', () => post('upgrade-database'))
                }
              >
                Upgrade database
              </Button>
            )}
            {core.newVersion && (
              <ConfirmButton
                disabled={disabled}
                title={`Update WordPress ke ${core.newVersion}?`}
                description={`Versi sekarang ${core.version}. ${BACKUP}`}
                confirmLabel="Update WordPress"
                onConfirm={() =>
                  act(`Mengupdate WordPress ke ${core.newVersion}`, () =>
                    post('update-core'),
                  )
                }
              >
                Update ke {core.newVersion}
              </ConfirmButton>
            )}
          </CardAction>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Plugin</CardTitle>
          <CardDescription>
            {plugins.length} terpasang, {updatable.length} bisa diupdate.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ItemGroup>
            {sorted.map((plugin) => (
              <PluginItem
                key={plugin.file}
                plugin={plugin}
                disabled={disabled}
                onUpdate={() =>
                  act(`Mengupdate ${plugin.name}`, () =>
                    post('update-plugin', { plugin: plugin.file }),
                  )
                }
                onRestore={() =>
                  act(`Mengembalikan ${plugin.name}`, () =>
                    post('restore-plugin', { plugin: plugin.file }),
                  )
                }
                onActive={(active) =>
                  act(`Menyimpan ${plugin.name}`, () =>
                    post('plugin-active', { plugin: plugin.file, active }),
                  )
                }
                onAutoUpdate={(enabled) =>
                  act(`Menyimpan ${plugin.name}`, () =>
                    post('plugin-auto-update', {
                      plugin: plugin.file,
                      enabled,
                    }),
                  )
                }
              />
            ))}
          </ItemGroup>
        </CardContent>
      </Card>
    </Page>
  )
}
