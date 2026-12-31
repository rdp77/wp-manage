import { ConnectorDownload } from '@/components/links'
import { ConfirmButton } from '@/components/page'
import { Button } from '@/components/ui/button'
import { UpdatableItem } from '@/components/updatable-item'
import type { PluginStatus } from '../../shared/types'

export function PluginItem({
  plugin,
  disabled,
  onUpdate,
  onActive,
  onAutoUpdate,
  onRestore,
}: {
  plugin: PluginStatus
  disabled: boolean
  onUpdate: () => void
  onActive: (active: boolean) => void
  onAutoUpdate: (enabled: boolean) => void
  onRestore: () => void
}) {
  const forPlugin = <span className="sr-only"> {plugin.name}</span>
  const shared = {
    id: plugin.file,
    kind: 'plugin',
    disabled,
    onUpdate,
    onAutoUpdate,
    onRestore,
  } as const
  // The connector cannot turn itself off, or go back to an older version.
  if (plugin.self)
    return (
      <UpdatableItem
        {...shared}
        item={{ ...plugin, previousVersion: null }}
        licenceNote=". Upload it by hand in wp-admin this time. After that you can update it here."
      >
        {plugin.newVersion && !plugin.canUpdate && <ConnectorDownload />}
      </UpdatableItem>
    )
  return (
    <UpdatableItem
      {...shared}
      item={plugin}
      licenceNote={
        plugin.fromGithub
          ? '. Update the WP Manage Connector first.'
          : undefined
      }
    >
      {plugin.active ? (
        <ConfirmButton
          variant="outline"
          size="sm"
          disabled={disabled}
          title={`Deactivate ${plugin.name}?`}
          description="The features of this plugin stop on your site at once."
          confirmLabel="Deactivate"
          onConfirm={() => onActive(false)}
        >
          Deactivate{forPlugin}
        </ConfirmButton>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => onActive(true)}
        >
          Activate{forPlugin}
        </Button>
      )}
    </UpdatableItem>
  )
}
