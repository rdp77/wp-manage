import { useState } from 'react'
import { PROGRAMS } from '@/components/missing-programs'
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
import type { BackupProgram, SiteBackup } from '../../shared/types'

export type RestoreParts = { files: boolean; database: boolean }

const EXTENSIONS = { lzma: '.tar.xz', zpaq: '.tar.zpaq' }

export function BackupItem({
  backup,
  missingPrograms,
  disabled,
  onRestore,
  onDelete,
}: {
  backup: SiteBackup
  missingPrograms: BackupProgram[]
  disabled: boolean
  onRestore: (parts: RestoreParts) => void
  onDelete: () => void
}) {
  const time = formatTime(backup.createdAt)
  const databaseOnly = backup.name.includes('Z_database.')
  const missing = missingPrograms.find((program) =>
    backup.name.includes(EXTENSIONS[program]),
  )
  return (
    <Item variant="outline" role="listitem">
      <ItemContent className="min-w-48">
        <ItemTitle className="flex-wrap">
          {time}
          {backup.local && <Badge variant="secondary">Computer</Badge>}
          {backup.s3 && <Badge variant="secondary">S3</Badge>}
          {databaseOnly && <Badge variant="outline">Only database</Badge>}
          {backup.name.endsWith('.enc') && (
            <Badge variant="outline">Encrypted</Badge>
          )}
        </ItemTitle>
        <ItemDescription>
          {formatBytes(backup.size)}
          {missing &&
            `. Install ${PROGRAMS[missing].name} on this computer to restore it.`}
        </ItemDescription>
      </ItemContent>
      <ItemActions className="flex-wrap">
        <RestoreButton
          time={time}
          databaseOnly={databaseOnly}
          disabled={disabled || missing !== undefined}
          onRestore={onRestore}
        />
        <ConfirmButton
          variant="ghost"
          size="sm"
          disabled={disabled}
          title={`Delete the backup of ${time}?`}
          description="It is deleted from this computer and from S3. This cannot be undone."
          confirmLabel="Delete"
          destructive
          onConfirm={onDelete}
        >
          Delete<span className="sr-only"> backup {time}</span>
        </ConfirmButton>
      </ItemActions>
    </Item>
  )
}

const PARTS = [
  { key: 'files', label: 'Files: WordPress, themes, plugins and media' },
  { key: 'database', label: 'Database: posts, settings and users' },
] as const

function RestoreButton({
  time,
  databaseOnly,
  disabled,
  onRestore,
}: {
  time: string
  databaseOnly: boolean
  disabled: boolean
  onRestore: (parts: RestoreParts) => void
}) {
  const [parts, setParts] = useState({
    files: !databaseOnly,
    database: true,
  })
  const [open, setOpen] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger
        render={<Button variant="outline" size="sm" disabled={disabled} />}
      >
        Restore<span className="sr-only"> backup {time}</span>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Restore to {time}?</AlertDialogTitle>
          <AlertDialogDescription>
            Everything that changed on the site after that time is lost,
            including posts, comments and new orders. When in doubt, make a new
            backup first.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <FieldSet>
          <FieldLegend variant="label">What to restore</FieldLegend>
          <FieldGroup className="gap-3">
            {PARTS.map(({ key, label }) => (
              <Field key={key} orientation="horizontal">
                <Checkbox
                  id={`restore-${key}`}
                  checked={parts[key]}
                  disabled={databaseOnly}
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
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={!parts.files && !parts.database}
            onClick={() => {
              setOpen(false)
              onRestore(parts)
            }}
          >
            Restore site
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
