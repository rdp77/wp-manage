import { useState } from 'react'
import { api, useAction } from '@/api'
import { CheckField, TextField } from '@/components/form-fields'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { FieldGroup } from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import type { KumaView, SiteView } from '../../shared/types'

const NOTHING = { url: '', apiKey: '', push: false, pushToken: '' }

/** Connects this app to an Uptime Kuma server, for all sites. */
export function KumaSettingsCard({
  kuma,
  sites,
  onSaved,
}: {
  kuma: KumaView
  sites: SiteView[]
  onSaved: (kuma: KumaView) => void
}) {
  const [push, setPush] = useState(kuma.push)
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useAction()

  const save = (input: typeof NOTHING) =>
    run('save', async () => {
      setSaved(false)
      onSaved(await api<KumaView>('PUT', '/uptime-kuma', input))
      setSaved(true)
    })

  const missing = sites.filter(({ id }) => !kuma.sites[id]).map((s) => s.name)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Uptime Kuma</CardTitle>
        <CardDescription>
          Shows what your own Uptime Kuma server measures of each site.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            const text = (name: string) => String(form.get(name) ?? '').trim()
            save({
              url: text('url'),
              apiKey: text('apiKey'),
              push,
              pushToken: text('pushToken'),
            })
          }}
        >
          <FieldGroup>
            {kuma.url && !kuma.error && missing.length > 0 && (
              <p className="wrap-anywhere text-muted-foreground text-sm">
                No monitor found for {missing.join(', ')}. Add one in Uptime
                Kuma with the address of the site. It shows up here by itself.
              </p>
            )}
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField
                name="url"
                label="Address"
                type="url"
                required
                placeholder="https://status.example.com"
                defaultValue={kuma.url ?? ''}
                hint="Use https when it is not in your own network."
              />
              <TextField
                name="apiKey"
                label="API key"
                type="password"
                autoComplete="new-password"
                hint={
                  kuma.hasKey
                    ? 'Leave empty to keep the present one.'
                    : 'Make one in Uptime Kuma under Settings, API Keys.'
                }
              />
            </div>
            <CheckField
              label="Warn me when WP Manage is off"
              checked={push}
              onCheckedChange={setPush}
              hint="WP Manage then reports to Uptime Kuma every minute. When that stops, checks and backups stand still, and Uptime Kuma sends its notification."
            />
            {push && (
              <TextField
                name="pushToken"
                label="Push URL"
                type="password"
                autoComplete="new-password"
                required={!kuma.push}
                hint={`${kuma.push ? 'Leave empty to keep the present one. ' : ''}Add a monitor of the type Push in Uptime Kuma, with a heartbeat interval of at least 180 seconds, and paste its push URL.`}
              />
            )}
            <ErrorNote>{error ?? kuma.pushError}</ErrorNote>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={busy !== null}>
                {busy && <Spinner data-icon="inline-start" />}
                {kuma.url ? 'Save' : 'Connect'}
              </Button>
              {kuma.url && (
                <ConfirmButton
                  type="button"
                  variant="outline"
                  disabled={busy !== null}
                  title="Disconnect Uptime Kuma?"
                  description="The address and the keys are deleted from this app. Nothing changes in Uptime Kuma, but a push monitor will report that WP Manage is off."
                  confirmLabel="Disconnect"
                  onConfirm={() => {
                    setPush(false)
                    save(NOTHING)
                  }}
                >
                  Disconnect
                </ConfirmButton>
              )}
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
