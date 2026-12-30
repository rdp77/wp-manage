import { createFileRoute, getRouteApi, useRouter } from '@tanstack/react-router'
import { DownloadIcon, ExternalLinkIcon, RefreshCwIcon } from 'lucide-react'
import { api, errorMessage, useAction } from '@/api'
import { ConfirmButton, ErrorNote, Page } from '@/components/page'
import { PluginReports } from '@/components/plugin-reports'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Field, FieldLabel } from '@/components/ui/field'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import type { PluginStatus, SiteStatus } from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/')({
  loader: ({ params }) =>
    api<SiteStatus | null>('GET', `/sites/${params.siteId}/status`),
  component: Updates,
})
const siteRoute = getRouteApi('/sites/$siteId')

const BACKUP =
  'Pastikan backup situs sudah ada. Aplikasi ini tidak membuat backup.'

function Updates() {
  const status = Route.useLoaderData()
  return status ? <UpdateList {...status} /> : <ConnectorMissing />
}

function SiteLink({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 underline underline-offset-4"
    >
      {url}
      <ExternalLinkIcon className="size-3.5" aria-hidden />
    </a>
  )
}

function ConnectorMissing() {
  const site = siteRoute.useLoaderData()
  const router = useRouter()
  const { busy, run } = useAction()
  return (
    <Page title={site.name} description={<SiteLink url={site.url} />}>
      <Card>
        <CardHeader>
          <CardTitle>Update belum tersedia</CardTitle>
          <CardDescription>
            Situs ini sudah terhubung. Untuk mengatur update WordPress dan
            plugin dari sini, pasang plugin WP Manage Connector: unduh, unggah
            di wp-admin lewat Plugins, Add New, Upload Plugin, lalu aktifkan.
          </CardDescription>
        </CardHeader>
        <CardFooter className="flex-wrap gap-2">
          <Button
            render={<a href="/api/connector.zip" download />}
            nativeButton={false}
          >
            <DownloadIcon data-icon="inline-start" />
            Unduh connector
          </Button>
          <Button
            variant="outline"
            disabled={busy !== null}
            onClick={() => run('check', () => router.invalidate())}
          >
            {busy ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <RefreshCwIcon data-icon="inline-start" />
            )}
            Cek lagi
          </Button>
        </CardFooter>
      </Card>
    </Page>
  )
}

function UpdateList({ core, php, plugins }: SiteStatus) {
  const site = siteRoute.useLoaderData()
  const router = useRouter()
  const { busy, error, run } = useAction()
  const disabled = busy !== null

  const updatable = plugins.filter((p) => p.newVersion && p.canUpdate)
  const sorted = plugins.toSorted(
    (a, b) => Number(!a.newVersion) - Number(!b.newVersion),
  )

  /** Reloads the status even after a failure: part of the work may be done. */
  const act = (label: string, action: () => Promise<unknown>) =>
    run(label, () => action().finally(() => router.invalidate()))

  const post = (path: string, body = {}) =>
    api('POST', `/sites/${site.id}/${path}`, body)

  const everything = [
    updatable.length > 0 && `${updatable.length} plugin`,
    core.newVersion && `WordPress ${core.newVersion}`,
  ]
    .filter(Boolean)
    .join(' dan ')

  // Plugins first, in the order WordPress uses for its automatic updates.
  const updateAll = () =>
    act(`Mengupdate ${everything}`, async () => {
      const failures: string[] = []
      for (const { file, name } of updatable)
        await post('update-plugin', { plugin: file }).catch((cause) =>
          failures.push(`${name}: ${errorMessage(cause)}`),
        )
      if (core.newVersion)
        await post('update-core').catch((cause) =>
          failures.push(`WordPress: ${errorMessage(cause)}`),
        )
      if (failures.length) throw new Error(failures.join(' '))
    })

  return (
    <Page
      title={site.name}
      description={<SiteLink url={site.url} />}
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
          {updatable.length + Number(core.newVersion !== null) > 1 && (
            <ConfirmButton
              disabled={disabled}
              title={`Update ${everything}?`}
              description={BACKUP}
              confirmLabel="Update semua"
              onConfirm={updateAll}
            >
              Update semua
            </ConfirmButton>
          )}
        </div>
      }
    >
      <div role="status" className="empty:hidden">
        {busy && (
          <Alert>
            <Spinner />
            <AlertTitle>{busy}…</AlertTitle>
            <AlertDescription>
              Jangan tutup halaman ini sampai selesai.
            </AlertDescription>
          </Alert>
        )}
      </div>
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

      <PluginReports key={site.id} site={site} />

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

function PluginItem({
  plugin,
  disabled,
  onUpdate,
  onActive,
  onAutoUpdate,
}: {
  plugin: PluginStatus
  disabled: boolean
  onUpdate: () => void
  onActive: (active: boolean) => void
  onAutoUpdate: (enabled: boolean) => void
}) {
  const switchId = `auto-${plugin.file}`
  const forPlugin = <span className="sr-only"> {plugin.name}</span>
  return (
    <Item variant="outline" role="listitem">
      <ItemContent className="min-w-48">
        <ItemTitle className="flex-wrap">
          {plugin.name}
          {!plugin.active && <Badge variant="outline">Nonaktif</Badge>}
          {plugin.newVersion && (
            <Badge variant="secondary">Versi {plugin.newVersion}</Badge>
          )}
        </ItemTitle>
        <ItemDescription>
          Versi {plugin.version}
          {plugin.newVersion &&
            !plugin.canUpdate &&
            '. Update butuh lisensi aktif.'}
        </ItemDescription>
      </ItemContent>
      <ItemActions className="flex-wrap">
        <Field orientation="horizontal" className="w-auto">
          <Switch
            id={switchId}
            checked={plugin.autoUpdate}
            disabled={disabled}
            onCheckedChange={onAutoUpdate}
          />
          <FieldLabel htmlFor={switchId}>
            Otomatis<span className="sr-only"> update {plugin.name}</span>
          </FieldLabel>
        </Field>
        {plugin.newVersion && plugin.canUpdate && (
          <Button size="sm" disabled={disabled} onClick={onUpdate}>
            Update{forPlugin}
          </Button>
        )}
        {!plugin.self &&
          (plugin.active ? (
            <ConfirmButton
              variant="outline"
              size="sm"
              disabled={disabled}
              title={`Nonaktifkan ${plugin.name}?`}
              description="Fitur dari plugin ini langsung berhenti di situsmu."
              confirmLabel="Nonaktifkan"
              onConfirm={() => onActive(false)}
            >
              Nonaktifkan{forPlugin}
            </ConfirmButton>
          ) : (
            <Button
              variant="outline"
              size="sm"
              disabled={disabled}
              onClick={() => onActive(true)}
            >
              Aktifkan{forPlugin}
            </Button>
          ))}
      </ItemActions>
    </Item>
  )
}
