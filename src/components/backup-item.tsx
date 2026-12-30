import { useState } from 'react'
import { ConfirmButton } from '@/components/page'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from '@/components/ui/item'
import { formatBytes, formatTime } from '@/format'
import type { SiteBackup } from '../../shared/types'

export type RestoreParts = { files: boolean; database: boolean }

export function BackupItem({
  backup,
  disabled,
  onRestore,
  onDelete,
}: {
  backup: SiteBackup
  disabled: boolean
  onRestore: (parts: RestoreParts) => void
  onDelete: () => void
}) {
  const time = formatTime(backup.createdAt)
  return (
    <Item variant="outline" role="listitem">
      <ItemContent className="min-w-48">
        <ItemTitle className="flex-wrap">
          {time}
          {backup.local && <Badge variant="secondary">Komputer</Badge>}
          {backup.s3 && <Badge variant="secondary">S3</Badge>}
        </ItemTitle>
        <ItemDescription>{formatBytes(backup.size)}</ItemDescription>
      </ItemContent>
      <ItemActions className="flex-wrap">
        <RestoreButton time={time} disabled={disabled} onRestore={onRestore} />
        <ConfirmButton
          variant="ghost"
          size="sm"
          disabled={disabled}
          title={`Hapus backup ${time}?`}
          description="Dihapus dari komputer ini dan dari S3. Tidak bisa dikembalikan."
          confirmLabel="Hapus"
          destructive
          onConfirm={onDelete}
        >
          Hapus<span className="sr-only"> backup {time}</span>
        </ConfirmButton>
      </ItemActions>
    </Item>
  )
}

const PARTS = [
  { key: 'files', label: 'File: WordPress, tema, plugin, dan media' },
  { key: 'database', label: 'Database: artikel, pengaturan, dan pengguna' },
] as const

function RestoreButton({
  time,
  disabled,
  onRestore,
}: {
  time: string
  disabled: boolean
  onRestore: (parts: RestoreParts) => void
}) {
  const [parts, setParts] = useState({ files: true, database: true })
  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={<Button variant="outline" size="sm" disabled={disabled} />}
      >
        Pulihkan<span className="sr-only"> backup {time}</span>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Pulihkan ke {time}?</AlertDialogTitle>
          <AlertDialogDescription>
            Semua perubahan di situs setelah waktu itu hilang, termasuk artikel,
            komentar, dan pesanan baru. Kalau ragu, buat backup baru dulu.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <FieldSet>
          <FieldLegend variant="label">Yang dipulihkan</FieldLegend>
          <FieldGroup className="gap-3">
            {PARTS.map(({ key, label }) => (
              <Field key={key} orientation="horizontal">
                <Checkbox
                  id={`restore-${key}`}
                  checked={parts[key]}
                  onCheckedChange={(checked) =>
                    setParts((all) => ({ ...all, [key]: checked }))
                  }
                />
                <FieldLabel htmlFor={`restore-${key}`}>{label}</FieldLabel>
              </Field>
            ))}
          </FieldGroup>
        </FieldSet>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={!parts.files && !parts.database}
            onClick={() => onRestore(parts)}
          >
            Pulihkan situs
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
