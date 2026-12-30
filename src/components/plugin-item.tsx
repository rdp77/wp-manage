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
          {!plugin.active && <Badge variant="outline">Nonaktif</Badge>}
          {plugin.newVersion && (
            <Badge variant="secondary">Versi {plugin.newVersion}</Badge>
          )}
        </ItemTitle>
        <ItemDescription>
          Versi {plugin.version}
          {plugin.newVersion &&
            !plugin.canUpdate &&
            (plugin.self
              ? '. Kali ini unggah manual di wp-admin. Setelah itu bisa diupdate dari sini.'
              : '. Update butuh lisensi aktif.')}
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
        {plugin.previousVersion && !plugin.self && (
          <ConfirmButton
            variant="outline"
            size="sm"
            disabled={disabled}
            title={`Kembalikan ${plugin.name} ke ${plugin.previousVersion}?`}
            description="Hanya file plugin yang kembali. Databasenya tidak, jadi cek situsmu sesudahnya. Update otomatis plugin ini juga dimatikan."
            confirmLabel="Kembalikan"
            onConfirm={onRestore}
          >
            Kembalikan ke {plugin.previousVersion}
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
