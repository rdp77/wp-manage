import type { ComponentProps, ReactNode } from 'react'
import { api, useAction } from '@/api'
import { ErrorNote } from '@/components/page'
import { Button } from '@/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import type { SiteView } from '../../shared/types'

function TextField({
  label,
  hint,
  ...props
}: ComponentProps<typeof Input> & { label: string; hint?: ReactNode }) {
  const hintId = `${props.name}-hint`
  return (
    <Field>
      <FieldLabel htmlFor={props.name}>{label}</FieldLabel>
      <Input
        id={props.name}
        autoComplete="off"
        aria-describedby={hint ? hintId : undefined}
        {...props}
      />
      {hint && <FieldDescription id={hintId}>{hint}</FieldDescription>}
    </Field>
  )
}

export function SiteForm({
  site,
  onSaved,
}: {
  site?: SiteView
  onSaved: (site: SiteView) => unknown
}) {
  const { busy, error, run } = useAction()

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const input = Object.fromEntries(new FormData(event.currentTarget))
        run('save', async () =>
          onSaved(
            site
              ? await api<SiteView>('PUT', `/sites/${site.id}`, input)
              : await api<SiteView>('POST', '/sites', input),
          ),
        )
      }}
    >
      <FieldGroup>
        <TextField
          name="url"
          label="Alamat situs"
          placeholder="https://contoh.com"
          inputMode="url"
          defaultValue={site?.url}
          required
        />
        <TextField
          name="username"
          label="Username WordPress"
          hint="Akunnya harus Administrator."
          defaultValue={site?.username}
          required
        />
        <TextField
          name="appPassword"
          label="Application Password"
          type="password"
          autoComplete="new-password"
          hint={
            site
              ? 'Kosongkan kalau tidak berubah.'
              : 'Buat di wp-admin: Users, Profile, Application Passwords. Ini bukan password login biasa.'
          }
          required={!site}
        />
        <TextField
          name="name"
          label="Nama (opsional)"
          maxLength={100}
          defaultValue={site?.name}
        />
        <FieldSet>
          <FieldLegend variant="label">Alamat MCP (opsional)</FieldLegend>
          <FieldDescription>
            Biarkan kosong kalau memakai MCP Adapter atau Elementor MCP resmi.
          </FieldDescription>
          <FieldGroup>
            <TextField
              name="mcpUrl"
              label="MCP WordPress dan Elementor"
              inputMode="url"
              defaultValue={site?.mcpUrl}
            />
            <TextField
              name="extraMcpUrl"
              label="MCP tambahan"
              hint="Untuk plugin EMCP Tools: https://contoh.com/wp-json/mcp/emcp-tools-server"
              inputMode="url"
              defaultValue={site?.extraMcpUrl ?? ''}
            />
          </FieldGroup>
        </FieldSet>
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" className="self-start" disabled={busy !== null}>
          {busy && <Spinner data-icon="inline-start" />}
          {busy ? 'Mengecek koneksi…' : 'Cek koneksi dan simpan'}
        </Button>
      </FieldGroup>
    </form>
  )
}
