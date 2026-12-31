import { useState } from 'react'
import { api, useAction } from '@/api'
import { TextField } from '@/components/form-fields'
import { ErrorNote } from '@/components/page'
import { Button } from '@/components/ui/button'
import {
  FieldDescription,
  FieldGroup,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import type { SiteView } from '../../shared/types'

export function SiteForm({
  site,
  onSaved,
}: {
  site?: SiteView
  onSaved: (site: SiteView) => unknown
}) {
  const { busy, error, run } = useAction()
  const [saved, setSaved] = useState(false)

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const input = Object.fromEntries(new FormData(event.currentTarget))
        setSaved(false)
        run('save', async () => {
          await onSaved(
            site
              ? await api<SiteView>('PUT', `/sites/${site.id}`, input)
              : await api<SiteView>('POST', '/sites', input),
          )
          setSaved(true)
        })
      }}
    >
      <FieldGroup>
        <TextField
          name="url"
          label="Site address"
          placeholder="https://example.com"
          inputMode="url"
          defaultValue={site?.url}
          required
        />
        <TextField
          name="username"
          label="WordPress username"
          hint="The account must be an Administrator."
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
              ? 'Leave empty to keep the present one.'
              : 'Create one in wp-admin: Users, Profile, Application Passwords. This is not the normal login password.'
          }
          required={!site}
        />
        <TextField
          name="name"
          label="Name (optional)"
          maxLength={100}
          defaultValue={site?.name}
        />
        <FieldSet>
          <FieldLegend variant="label">MCP address (optional)</FieldLegend>
          <FieldDescription>
            Leave empty if you use the MCP Adapter or the official Elementor
            MCP.
          </FieldDescription>
          <FieldGroup>
            <TextField
              name="mcpUrl"
              label="WordPress and Elementor MCP"
              inputMode="url"
              defaultValue={site?.mcpUrl ?? ''}
            />
            <TextField
              name="extraMcpUrl"
              label="Additional MCP"
              hint="For the EMCP Tools plugin: https://example.com/wp-json/mcp/emcp-tools-server"
              inputMode="url"
              defaultValue={site?.extraMcpUrl ?? ''}
            />
          </FieldGroup>
        </FieldSet>
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" className="self-start" disabled={busy !== null}>
          {busy && <Spinner data-icon="inline-start" />}
          {busy ? 'Checking the connection…' : 'Check connection and save'}
        </Button>
        <p role="status" className="empty:hidden">
          {saved && 'Saved.'}
        </p>
      </FieldGroup>
    </form>
  )
}
