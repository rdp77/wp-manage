import { ConnectorDownload } from '@/components/links'
import { ConfirmButton } from '@/components/page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from '@/components/ui/item'
import { Switch } from '@/components/ui/switch'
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
  const switchId = `auto-${plugin.file}`
  const forPlugin = <span className="sr-only"> {plugin.name}</span>
  return (
    <Item variant="outline" role="listitem">
      <ItemContent className="min-w-48">
        <ItemTitle className="flex-wrap">
          {plugin.name}
          {!plugin.active && <Badge variant="outline">Inactive</Badge>}
          {plugin.newVersion && (
            <Badge variant="secondary">Version {plugin.newVersion}</Badge>
          )}
        </ItemTitle>
        <ItemDescription>
          Version {plugin.version}
          {plugin.newVersion &&
            !plugin.canUpdate &&
            (plugin.self
              ? '. Upload it by hand in wp-admin this time. After that you can update it here.'
              : '. The update needs an active licence.')}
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
            Automatic<span className="sr-only"> updates of {plugin.name}</span>
          </FieldLabel>
        </Field>
        {plugin.newVersion && plugin.canUpdate && (
          <Button size="sm" disabled={disabled} onClick={onUpdate}>
            Update{forPlugin}
          </Button>
        )}
        {plugin.previousVersion && !plugin.self && (
          <ConfirmButton
            variant="outline"
            size="sm"
            disabled={disabled}
            title={`Put ${plugin.name} back to ${plugin.previousVersion}?`}
            description="Only the plugin files go back, not the database, so check your site afterwards. This also turns off automatic updates of the plugin."
            confirmLabel="Put back"
            onConfirm={onRestore}
          >
            Back to {plugin.previousVersion}
            {forPlugin}
          </ConfirmButton>
        )}
        {plugin.self && plugin.newVersion && !plugin.canUpdate && (
          <ConnectorDownload />
        )}
        {!plugin.self &&
          (plugin.active ? (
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
          ))}
      </ItemActions>
    </Item>
  )
}
