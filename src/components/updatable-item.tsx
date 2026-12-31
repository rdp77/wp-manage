import type { ReactNode } from 'react'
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

/** A plugin or theme with what both can do. `children` are more actions. */
export function UpdatableItem({
  id,
  kind,
  item,
  licenceNote = item.fromGithub
    ? '. Update the WP Manage Connector first.'
    : '. The update needs an active licence.',
  required = false,
  disabled,
  onUpdate,
  onAutoUpdate,
  onRestore,
  children,
}: {
  id: string
  kind: 'plugin' | 'theme'
  item: {
    name: string
    version: string
    active: boolean
    newVersion: string | null
    canUpdate: boolean
    autoUpdate: boolean
    previousVersion?: string | null
    fromGithub?: boolean
  }
  /** Why an update that exists cannot be installed here. */
  licenceNote?: string
  /** Highlights an item this app cannot work without. */
  required?: boolean
  disabled: boolean
  onUpdate: () => void
  onAutoUpdate: (enabled: boolean) => void
  onRestore: () => void
  children?: ReactNode
}) {
  const { name, newVersion, previousVersion } = item
  const switchId = `auto-${kind}-${id}`
  const forItem = <span className="sr-only"> {name}</span>
  return (
    <Item
      variant="outline"
      role="listitem"
      className={required ? 'border-primary bg-muted/50' : undefined}
    >
      <ItemContent className="min-w-48">
        <ItemTitle className="flex-wrap">
          {name}
          {required && <Badge>Required</Badge>}
          {!item.active && <Badge variant="outline">Inactive</Badge>}
          {newVersion && (
            <Badge variant="secondary">Version {newVersion}</Badge>
          )}
        </ItemTitle>
        <ItemDescription>
          Version {item.version}
          {newVersion && !item.canUpdate && licenceNote}
        </ItemDescription>
      </ItemContent>
      <ItemActions className="flex-wrap">
        <Field orientation="horizontal" className="w-auto">
          <Switch
            id={switchId}
            checked={item.autoUpdate}
            disabled={disabled}
            onCheckedChange={onAutoUpdate}
          />
          <FieldLabel htmlFor={switchId}>
            Automatic<span className="sr-only"> updates of {name}</span>
          </FieldLabel>
        </Field>
        {newVersion && item.canUpdate && (
          <Button size="sm" disabled={disabled} onClick={onUpdate}>
            Update{forItem}
          </Button>
        )}
        {previousVersion && (
          <ConfirmButton
            variant="outline"
            size="sm"
            disabled={disabled}
            title={`Put ${name} back to ${previousVersion}?`}
            description={`Only the ${kind} files go back, not the database, so check your site afterwards. This also turns off automatic updates of the ${kind}.`}
            confirmLabel="Put back"
            onConfirm={onRestore}
          >
            Back to {previousVersion}
            {forItem}
          </ConfirmButton>
        )}
        {children}
      </ItemActions>
    </Item>
  )
}
