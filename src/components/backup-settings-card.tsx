import { type ComponentProps, type ReactNode, useState } from 'react'
import { api, useAction } from '@/api'
import { MissingPrograms } from '@/components/missing-programs'
import { ErrorNote } from '@/components/page'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Spinner } from '@/components/ui/spinner'
import type {
  BackupProgram,
  BackupSettings,
  BackupSettingsView,
} from '../../shared/types'

/** Settings for the backups of all sites. */
export function BackupSettingsCard({
  settings,
  onSaved,
  onRetry,
}: {
  settings: BackupSettingsView
  onSaved: () => unknown
  onRetry: () => unknown
}) {
  const [destination, setDestination] = useState(settings.destination)
  const [encrypt, setEncrypt] = useState(settings.encrypt)
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useAction()

  const save = (form: FormData) =>
    run('save', async () => {
      setSaved(false)
      await api('PUT', '/backup-settings', readForm(form, settings))
      setSaved(true)
      await onSaved()
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Backup settings</CardTitle>
        <CardDescription>For all sites.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            save(new FormData(event.currentTarget))
          }}
        >
          <FieldGroup>
            <div className="grid gap-5 sm:grid-cols-2">
              <Choice
                name="level"
                label="Compression"
                defaultValue={settings.level}
                hint="Compared with Maximum, 7-Zip is about 8% smaller and zpaq 13%, but they take longer. Images and videos hardly shrink."
              >
                <NativeSelectOption value={3}>Fast</NativeSelectOption>
                <NativeSelectOption value={12}>High</NativeSelectOption>
                <NativeSelectOption value={19}>Maximum</NativeSelectOption>
                <ProgramOption
                  program="lzma"
                  label="Very high (7-Zip)"
                  settings={settings}
                />
                <ProgramOption
                  program="zpaq"
                  label="Smallest (zpaq)"
                  settings={settings}
                />
              </Choice>
              <Choice
                name="schedule"
                label="Automatic schedule"
                defaultValue={settings.schedule}
                hint="Works while this app is running."
              >
                <NativeSelectOption value="off">Off</NativeSelectOption>
                <NativeSelectOption value="daily">Every day</NativeSelectOption>
                <NativeSelectOption value="weekly">
                  Every week
                </NativeSelectOption>
              </Choice>
              <Choice
                name="destination"
                label="Store in"
                value={destination}
                onChange={(event) =>
                  setDestination(
                    event.target.value as BackupSettings['destination'],
                  )
                }
              >
                <NativeSelectOption value="local">
                  This computer
                </NativeSelectOption>
                <NativeSelectOption value="s3">S3</NativeSelectOption>
                <NativeSelectOption value="both">
                  This computer and S3
                </NativeSelectOption>
              </Choice>
              <TextField
                name="keep"
                label="Maximum number per site"
                type="number"
                min={1}
                max={365}
                required
                defaultValue={settings.keep}
                hint="The oldest ones are deleted after a new backup succeeds."
              />
            </div>
            <MissingPrograms
              title="Not every compression is available"
              programs={settings.missingPrograms}
              onRetry={onRetry}
            />
            <CheckField
              name="beforeUpdate"
              label="Back up before every update"
              defaultChecked={settings.beforeUpdate}
              hint="An update then takes longer, and does not start when the backup fails. A backup of less than an hour ago counts too."
            />
            <CheckField
              name="encrypt"
              label="Encrypt backups with a password"
              checked={encrypt}
              onCheckedChange={setEncrypt}
              hint="For new backups. The present ones stay as they are."
            />
            {encrypt && (
              <TextField
                name="password"
                label="Backup password"
                type="password"
                minLength={12}
                autoComplete="new-password"
                required={!settings.hasPassword}
                hint={`${settings.hasPassword ? 'Leave empty to keep the present one. Backups made with it need it again after a change. ' : ''}Keep it somewhere safe outside this app too: without it nobody can restore these backups.`}
              />
            )}
            {destination !== 'local' && <S3Fields s3={settings.s3} />}
            <ErrorNote>{error}</ErrorNote>
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={busy !== null}>
                {busy && <Spinner data-icon="inline-start" />}
                Save
              </Button>
              <p role="status" className="text-sm empty:hidden">
                {saved && !busy && 'Saved.'}
              </p>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}

/** Keeps the S3 details when their fields are hidden. */
function readForm(form: FormData, { s3 }: BackupSettings) {
  const text = (name: string) => String(form.get(name) ?? '')
  return {
    level: Number(text('level')) || text('level'),
    schedule: text('schedule'),
    destination: text('destination'),
    keep: Number(text('keep')),
    beforeUpdate: form.has('beforeUpdate'),
    encrypt: form.has('encrypt'),
    password: text('password'),
    s3: form.has('bucket')
      ? {
          endpoint: text('endpoint').trim(),
          region: text('region'),
          bucket: text('bucket'),
          folder: text('folder'),
          accessKeyId: text('accessKeyId'),
          secretAccessKey: text('secretAccessKey'),
        }
      : s3 && { ...s3, secretAccessKey: '' },
  }
}

function S3Fields({ s3 }: { s3: BackupSettings['s3'] }) {
  return (
    <FieldSet>
      <FieldLegend>S3</FieldLegend>
      <FieldDescription>
        Make sure the bucket is not public. A backup contains the database and
        its password.
      </FieldDescription>
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          name="endpoint"
          label="Endpoint"
          type="url"
          defaultValue={s3?.endpoint}
          hint="Leave empty for Amazon S3. Fill in for other services, such as Cloudflare R2 or MinIO."
        />
        <TextField
          name="region"
          label="Region"
          required
          defaultValue={s3?.region}
          hint="For example ap-southeast-3. For R2, enter auto."
        />
        <TextField
          name="bucket"
          label="Bucket"
          required
          defaultValue={s3?.bucket}
        />
        <TextField
          name="folder"
          label="Folder (optional)"
          defaultValue={s3?.folder}
        />
        <TextField
          name="accessKeyId"
          label="Access key"
          required
          defaultValue={s3?.accessKeyId}
        />
        <TextField
          name="secretAccessKey"
          label="Secret key"
          type="password"
          required={!s3}
          hint={s3 ? 'Leave empty to keep the present one.' : undefined}
        />
      </div>
    </FieldSet>
  )
}

function ProgramOption({
  program,
  label,
  settings: { level, missingPrograms },
}: {
  program: BackupProgram
  label: string
  settings: BackupSettingsView
}) {
  const missing = missingPrograms.includes(program)
  return (
    // The form leaves out a disabled option, so the present one stays enabled.
    <NativeSelectOption value={program} disabled={missing && level !== program}>
      {missing ? `${label}, not installed` : label}
    </NativeSelectOption>
  )
}

function TextField({
  name,
  label,
  hint,
  ...props
}: ComponentProps<typeof Input> & { label: string; hint?: ReactNode }) {
  const id = `backup-${name}`
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} name={name} autoComplete="off" {...props} />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  )
}

function CheckField({
  name,
  label,
  hint,
  ...props
}: ComponentProps<typeof Checkbox> & { label: string; hint: string }) {
  const id = `backup-${name}`
  return (
    <Field orientation="horizontal">
      <Checkbox id={id} name={name} {...props} />
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <FieldDescription>{hint}</FieldDescription>
      </FieldContent>
    </Field>
  )
}

function Choice({
  name,
  label,
  hint,
  ...props
}: ComponentProps<typeof NativeSelect> & { label: string; hint?: string }) {
  const id = `backup-${name}`
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <NativeSelect id={id} name={name} {...props} />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  )
}
