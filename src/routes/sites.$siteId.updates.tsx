import { createFileRoute, getRouteApi, useRouter } from '@tanstack/react-router'
import { RefreshCwIcon } from 'lucide-react'
import { useCallback } from 'react'
import { api, useAction } from '@/api'
import { GithubPluginsCard } from '@/components/github-plugins-card'
import { ConfirmButton, ErrorNote, Page } from '@/components/page'
import { PluginItem } from '@/components/plugin-item'
import { ConnectorNotice } from '@/components/setup-notice'
import { ThemeItem } from '@/components/theme-item'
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
import { VulnerabilityCard } from '@/components/vulnerability-card'
import { formatTime } from '@/format'
import { useMenuUpdate } from '@/installed-plugins'
import { countUpdates, updatablePlugins, updatableThemes } from '@/site-status'
import {
  BACKUP,
  describeJob,
  describeUpdates,
  findUpdate,
  useUpdateJobs,
} from '@/updates'
import type { SiteStatus } from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/updates')({
  loader: ({ params }) =>
    api<SiteStatus | null>('GET', `/sites/${params.siteId}/status`),
  component: Updates,
})
const siteRoute = getRouteApi('/sites/$siteId')

function Updates() {
  const status = Route.useLoaderData()
  useMenuUpdate(status)
  return status ? <UpdateList status={status} /> : <ConnectorMissing />
}

function ConnectorMissing() {
  const site = siteRoute.useLoaderData()
  const router = useRouter()
  return (
    <Page title="Updates" description={site.name}>
      <ConnectorNotice
        feature="WordPress and plugin updates"
        onRetry={() => router.invalidate()}
      />
    </Page>
  )
}

const updatesFirst = <T extends { newVersion: string | null }>(items: T[]) =>
  items.toSorted((a, b) => Number(!a.newVersion) - Number(!b.newVersion))

/** The connector stays on top: this app cannot work without it. */
const connectorFirst = (plugins: SiteStatus['plugins']) =>
  updatesFirst(plugins).toSorted((a, b) => Number(!a.self) - Number(!b.self))

function UpdateList({ status }: { status: SiteStatus }) {
  const { core, php, plugins, themes } = status
  const site = siteRoute.useLoaderData()
  const router = useRouter()
  const { busy, error, run } = useAction()
  const reload = useCallback(() => router.invalidate(), [router])
  const { jobs, running, start } = useUpdateJobs(reload, site.id)
  const item = findUpdate(jobs, site.id)
  const finishedAt = jobs[0]?.finishedAt
  const disabled = busy !== null || running

  const updatable = updatablePlugins(status)

  /** Reloads the status even after a failure: part of the work may be done. */
  const act = (label: string, action: () => Promise<unknown>) =>
    run(label, () => action().finally(() => router.invalidate()))

  const post = (path: string, body = {}) =>
    api('POST', `/sites/${site.id}/${path}`, body)

  const update = (only?: string) =>
    run('Starting the update', () => start([site.id], only))

  const everything = describeUpdates(status)

  return (
    <Page
      title="Updates"
      description={site.name}
      actions={
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={disabled}
            onClick={() =>
              act('Checking for updates', () =>
                api('GET', `/sites/${site.id}/status?refresh=1`),
              )
            }
          >
            <RefreshCwIcon data-icon="inline-start" />
            Check for updates
          </Button>
          {countUpdates(status) > 1 && (
            <ConfirmButton
              disabled={disabled}
              title={`Update ${everything}?`}
              description={BACKUP}
              confirmLabel="Update all"
              onConfirm={() => update()}
            >
              Update all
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
              Goes on when you close this page, as long as the app runs.
            </AlertDescription>
          </Alert>
        )}
      </div>
      {finishedAt && item?.error && (
        <ErrorNote>
          Update {formatTime(finishedAt)}: {item.error}
        </ErrorNote>
      )}
      <ErrorNote>{error}</ErrorNote>

      <VulnerabilityCard key={site.id} site={site} status={status} />

      <Card>
        <CardHeader>
          <CardTitle>WordPress {core.version}</CardTitle>
          <CardDescription>
            {core.newVersion
              ? `Version ${core.newVersion} is available.`
              : 'Up to date.'}{' '}
            PHP {php}.
          </CardDescription>
          <CardAction className="flex flex-wrap justify-end gap-2">
            {core.databaseOutdated && (
              <Button
                variant="outline"
                disabled={disabled}
                onClick={() =>
                  act('Upgrading the database', () => post('upgrade-database'))
                }
              >
                Upgrade database
              </Button>
            )}
            {core.newVersion && (
              <ConfirmButton
                disabled={disabled}
                title={`Update WordPress to ${core.newVersion}?`}
                description={`The present version is ${core.version}. ${BACKUP}`}
                confirmLabel="Update WordPress"
                onConfirm={() => update('core')}
              >
                Update to {core.newVersion}
              </ConfirmButton>
            )}
          </CardAction>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Plugins</CardTitle>
          <CardDescription>
            {plugins.length} installed, {updatable.length} can be updated.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ItemGroup>
            {connectorFirst(plugins).map((plugin) => (
              <PluginItem
                key={plugin.file}
                plugin={plugin}
                disabled={disabled}
                onUpdate={() => update(`plugin:${plugin.file}`)}
                onRestore={() =>
                  act(`Putting back ${plugin.name}`, () =>
                    post('restore-plugin', { plugin: plugin.file }),
                  )
                }
                onActive={(active) =>
                  act(`Saving ${plugin.name}`, () =>
                    post('plugin-active', { plugin: plugin.file, active }),
                  )
                }
                onAutoUpdate={(enabled) =>
                  act(`Saving ${plugin.name}`, () =>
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

      <GithubPluginsCard
        status={status}
        disabled={disabled}
        onInstall={({ name, file }) =>
          act(`Installing ${name}`, () =>
            post('install-plugin', { plugin: file }),
          )
        }
      />

      {themes && (
        <Card>
          <CardHeader>
            <CardTitle>Themes</CardTitle>
            <CardDescription>
              {themes.length} installed, {updatableThemes(status).length} can be
              updated.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ItemGroup>
              {updatesFirst(themes).map((theme) => (
                <ThemeItem
                  key={theme.slug}
                  theme={theme}
                  disabled={disabled}
                  onUpdate={() => update(`theme:${theme.slug}`)}
                  onRestore={() =>
                    act(`Putting back ${theme.name}`, () =>
                      post('restore-theme', { theme: theme.slug }),
                    )
                  }
                  onAutoUpdate={(enabled) =>
                    act(`Saving ${theme.name}`, () =>
                      post('theme-auto-update', { theme: theme.slug, enabled }),
                    )
                  }
                />
              ))}
            </ItemGroup>
          </CardContent>
        </Card>
      )}
    </Page>
  )
}
