import { type ComponentProps, type ReactNode, useState } from 'react'
import { api, useAction } from '@/api'
import { ErrorNote } from '@/components/page'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Spinner } from '@/components/ui/spinner'
import type { BackupSettings } from '../../shared/types'

/** Settings for the backups of all sites. */
export function BackupSettingsCard({
  settings,
  onSaved,
}: {
  settings: BackupSettings
  onSaved: () => unknown
}) {
  const [destination, setDestination] = useState(settings.destination)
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
        <CardTitle>Pengaturan backup</CardTitle>
        <CardDescription>Berlaku untuk semua situs.</CardDescription>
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
                label="Kompresi"
                defaultValue={settings.level}
                hint="Dibanding Maksimal, 7-Zip sekitar 8% dan zpaq 13% lebih kecil, tapi lebih lama. Gambar dan video hampir tidak mengecil."
              >
                <NativeSelectOption value={3}>Cepat</NativeSelectOption>
                <NativeSelectOption value={12}>Tinggi</NativeSelectOption>
                <NativeSelectOption value={19}>Maksimal</NativeSelectOption>
                <NativeSelectOption value="lzma">
                  Sangat tinggi (7-Zip)
                </NativeSelectOption>
                <NativeSelectOption value="zpaq">
                  Paling kecil (zpaq)
                </NativeSelectOption>
              </Choice>
              <Choice
                name="schedule"
                label="Jadwal otomatis"
                defaultValue={settings.schedule}
                hint="Berjalan selama aplikasi ini menyala."
              >
                <NativeSelectOption value="off">Mati</NativeSelectOption>
                <NativeSelectOption value="daily">
                  Setiap hari
                </NativeSelectOption>
                <NativeSelectOption value="weekly">
                  Setiap minggu
                </NativeSelectOption>
              </Choice>
              <Choice
                name="destination"
                label="Simpan di"
                value={destination}
                onChange={(event) =>
                  setDestination(
                    event.target.value as BackupSettings['destination'],
                  )
                }
              >
                <NativeSelectOption value="local">
                  Komputer ini
                </NativeSelectOption>
                <NativeSelectOption value="s3">S3</NativeSelectOption>
                <NativeSelectOption value="both">
                  Komputer ini dan S3
                </NativeSelectOption>
              </Choice>
              <TextField
                name="keep"
                label="Jumlah maksimal per situs"
                type="number"
                min={1}
                max={365}
                required
                defaultValue={settings.keep}
                hint="Yang paling lama dihapus setelah backup baru berhasil."
              />
            </div>
            {destination !== 'local' && <S3Fields s3={settings.s3} />}
            <ErrorNote>{error}</ErrorNote>
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={busy !== null}>
                {busy && <Spinner data-icon="inline-start" />}
                Simpan
              </Button>
              <p role="status" className="text-sm empty:hidden">
                {saved && !busy && 'Tersimpan.'}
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
        Pastikan bucket-nya tidak publik. Isi backup mencakup database dan
        password database situs.
      </FieldDescription>
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          name="endpoint"
          label="Endpoint"
          type="url"
          defaultValue={s3?.endpoint}
          hint="Kosongkan untuk Amazon S3. Isi untuk layanan lain, seperti Cloudflare R2 atau MinIO."
        />
        <TextField
          name="region"
          label="Region"
          required
          defaultValue={s3?.region}
          hint="Misalnya ap-southeast-3. Untuk R2, isi auto."
        />
        <TextField
          name="bucket"
          label="Bucket"
          required
          defaultValue={s3?.bucket}
        />
        <TextField
          name="folder"
          label="Folder (opsional)"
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
          hint={s3 ? 'Kosongkan kalau tidak berubah.' : undefined}
        />
      </div>
    </FieldSet>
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
