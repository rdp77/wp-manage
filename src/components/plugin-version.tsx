import { useCallback, useState } from 'react'
import { api, useAction, useApi } from '@/api'
import { ErrorNote } from '@/components/page'
import { PluginActivity } from '@/components/plugin-state'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { UpdatableItem } from '@/components/updatable-item'
import { findPlugin } from '@/installed-plugins'
import { describeJob, useUpdateJob } from '@/updates'
import type { GithubView, SiteStatus, SiteView } from '../../shared/types'

/** The version of a plugin from GitHub, and its updates, on its own page. */
export function PluginVersion({
  site,
  mainFile,
  onUpdated,
}: {
  site: SiteView
  /** The PHP file of the plugin, without its folder. */
  mainFile: string
  onUpdated: () => void
}) {
  const path = `/sites/${site.id}`
  const status = useApi<SiteStatus | null>(`${path}/status`)
  const github = useApi<GithubView>('/github')
  const { busy, error, run } = useAction()
  // An older job can be about another plugin.
  const [started, setStarted] = useState(false)

  const reload = async (refresh = false) => {
    status.setData(
      await api('GET', `${path}/status${refresh ? '?refresh=1' : ''}`),
    )
    // After the status, which asks GitHub again.
    github.setData(await api('GET', '/github'))
  }
  const { setData } = status
  const finish = useCallback(() => {
    // The page keeps the last data when this fails.
    api<SiteStatus | null>('GET', `${path}/status`).then(setData, () => {})
    onUpdated()
  }, [path, setData, onUpdated])
  const { job, running, start } = useUpdateJob(finish)

  if (!status.result)
    return (
      <div role="status" aria-label="Loading version">
        <Skeleton className="h-16" />
      </div>
    )
  if ('error' in status.result)
    return <ErrorNote>{status.result.error}</ErrorNote>
  const plugin = findPlugin(status.result.data, mainFile)
  // The page itself says what is missing.
  if (!plugin) return null

  const item = job?.items.find(({ siteId }) => siteId === site.id)
  const change = (route: string, body: object) =>
    run(route, () =>
      api('POST', `${path}/${route}`, { plugin: plugin.file, ...body }).finally(
        reload,
      ),
    )
  const source =
    github.result && 'data' in github.result
      ? github.result.data.plugins.find(({ file }) =>
          file.endsWith(`/${mainFile}`),
        )
      : undefined

  return (
    <section aria-label="Version" className="flex flex-col gap-3">
      <UpdatableItem
        id={plugin.file}
        kind="plugin"
        item={plugin}
        disabled={busy !== null || running}
        onUpdate={() =>
          run('update', async () => {
            await start([site.id], `plugin:${plugin.file}`)
            setStarted(true)
          })
        }
        onAutoUpdate={(enabled) => change('plugin-auto-update', { enabled })}
        onRestore={() => change('restore-plugin', {}).then(onUpdated)}
      >
        <Button
          variant="outline"
          size="sm"
          disabled={busy !== null || running}
          onClick={() => run('check', () => reload(true))}
        >
          {busy === 'check' && <Spinner data-icon="inline-start" />}
          Check for updates
        </Button>
      </UpdatableItem>
      {source && (
        <p role="status" className="text-muted-foreground text-sm">
          {source.error ??
            (plugin.newVersion
              ? `Version ${plugin.newVersion} is on GitHub.`
              : 'This is the newest version on GitHub.')}
        </p>
      )}
      <PluginActivity title={running ? `${describeJob(item)}…` : null}>
        Goes on when you close this page, as long as the app runs.
      </PluginActivity>
      <ErrorNote>
        {error ?? (started && !running ? item?.error : null)}
      </ErrorNote>
    </section>
  )
}
