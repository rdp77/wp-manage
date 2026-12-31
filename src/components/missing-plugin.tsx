import { Link } from '@tanstack/react-router'
import { api, useAction, useApi } from '@/api'
import { ButtonLink } from '@/components/links'
import { ErrorNote } from '@/components/page'
import { SetupNotice } from '@/components/setup-notice'
import { Button, buttonVariants } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { findPlugin, useMenuUpdate } from '@/installed-plugins'
import type { PluginStatus, SiteStatus, SiteView } from '../../shared/types'

/** Asks the site whether a plugin that does not answer is inactive or not installed. */
export function MissingPlugin({
  site,
  plugin,
  mainFile,
  purpose,
  installPath,
  onRetry,
}: {
  site: SiteView
  plugin: string
  mainFile: string
  purpose: string
  installPath?: string
  onRetry: () => void
}) {
  const { result, reload } = useApi<SiteStatus | null>(
    `/sites/${site.id}/status`,
  )
  const status = result && 'data' in result ? result.data : null
  useMenuUpdate(status)

  if (!result)
    return (
      <div role="status" aria-label={`Looking for ${plugin}`}>
        <Skeleton className="h-44" />
      </div>
    )
  if ('error' in result)
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorNote>{result.error}</ErrorNote>
        <Button variant="outline" onClick={reload}>
          Try again
        </Button>
      </div>
    )

  const installed = findPlugin(status, mainFile)
  if (!installed)
    return (
      <SetupNotice
        title={`${plugin} is not installed`}
        action={
          installPath ? (
            <ButtonLink href={`${site.url}/wp-admin/${installPath}`}>
              Install in wp-admin
            </ButtonLink>
          ) : (
            <Link
              to="/sites/$siteId/updates"
              params={{ siteId: String(site.id) }}
              className={buttonVariants()}
            >
              Install on the Updates page
            </Link>
          )
        }
        onRetry={onRetry}
      >
        {purpose}
      </SetupNotice>
    )
  if (installed.active)
    return (
      <SetupNotice
        title={`${plugin} does not respond`}
        action={
          <ButtonLink href={`${site.url}/wp-admin/plugins.php`}>
            Open plugins in wp-admin
          </ButtonLink>
        }
        onRetry={onRetry}
      >
        It is active, but its data cannot be read. Check that it is up to date.
      </SetupNotice>
    )
  return (
    <InactivePlugin site={site} plugin={installed} onRetry={onRetry}>
      {purpose}
    </InactivePlugin>
  )
}

function InactivePlugin({
  site,
  plugin,
  onRetry,
  children,
}: {
  site: SiteView
  plugin: PluginStatus
  onRetry: () => void
  children: string
}) {
  const { busy, error, run } = useAction()
  const activate = () =>
    run('activate', async () => {
      await api('POST', `/sites/${site.id}/plugin-active`, {
        plugin: plugin.file,
        active: true,
      })
      onRetry()
    })
  return (
    <>
      <SetupNotice
        title={`${plugin.name} is installed, but not active`}
        action={
          <Button disabled={busy !== null} onClick={activate}>
            {busy && <Spinner data-icon="inline-start" />}
            Activate
          </Button>
        }
        onRetry={onRetry}
      >
        {children}
      </SetupNotice>
      <ErrorNote>{error}</ErrorNote>
    </>
  )
}
