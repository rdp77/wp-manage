import { useApi } from '@/api'
import { ConfirmButton, ErrorNote } from '@/components/page'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item'
import { findPlugin } from '@/installed-plugins'
import type {
  GithubPluginView,
  GithubView,
  SiteStatus,
} from '../../shared/types'

/** Plugins from GitHub that the site does not have, or whose newest version is unknown. */
export function GithubPluginsCard({
  status,
  disabled,
  onInstall,
}: {
  status: SiteStatus
  disabled: boolean
  onInstall: (plugin: GithubPluginView) => void
}) {
  const { result, reload } = useApi<GithubView>('/github')
  if (!result) return null
  if ('error' in result)
    return <ErrorNote onRetry={reload}>{result.error}</ErrorNote>

  const isInstalled = ({ file }: GithubPluginView) =>
    findPlugin(status, file.split('/')[1]) !== undefined
  const shown = result.data.plugins.filter(
    (plugin) => plugin.error || !isInstalled(plugin),
  )
  if (!shown.length) return null

  const isOutdated = status.plugins.some(
    ({ self, newVersion }) => self && newVersion,
  )
  const describe = ({ version, error }: GithubPluginView) => {
    if (error) return error
    if (isOutdated) return 'Update the WP Manage Connector first.'
    return `Version ${version}`
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Plugins from GitHub</CardTitle>
        <CardDescription>These are not on wordpress.org.</CardDescription>
      </CardHeader>
      <CardContent>
        <ItemGroup>
          {shown.map((plugin) => (
            <Item key={plugin.file} variant="outline" role="listitem">
              <ItemContent className="min-w-48">
                <ItemTitle>{plugin.name}</ItemTitle>
                <ItemDescription className="line-clamp-none">
                  {describe(plugin)}
                </ItemDescription>
              </ItemContent>
              {!isInstalled(plugin) && (
                <ItemActions>
                  <ConfirmButton
                    size="sm"
                    disabled={disabled || isOutdated || !plugin.version}
                    title={`Install ${plugin.name} ${plugin.version}?`}
                    description="It is activated at once. When it breaks the site, it is turned off again."
                    confirmLabel="Install"
                    onConfirm={() => onInstall(plugin)}
                  >
                    Install {plugin.name}
                  </ConfirmButton>
                </ItemActions>
              )}
            </Item>
          ))}
        </ItemGroup>
      </CardContent>
    </Card>
  )
}
