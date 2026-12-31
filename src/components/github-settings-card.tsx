import { useState } from 'react'
import { api, useAction } from '@/api'
import { TextField } from '@/components/form-fields'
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
import type { GithubView } from '../../shared/types'

/** The access to plugins that come from GitHub, for all sites. */
export function GithubSettingsCard({
  github,
  onSaved,
}: {
  github: GithubView
  onSaved: (github: GithubView) => void
}) {
  const [token, setToken] = useState('')
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useAction()

  const save = (next: string) =>
    run('save', async () => {
      setSaved(false)
      onSaved(await api<GithubView>('PUT', '/github', { token: next }))
      setToken('')
      setSaved(true)
    })

  const closed = github.plugins.filter(({ isPrivate }) => isPrivate)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Plugins from GitHub</CardTitle>
        <CardDescription>
          Install and update them on the "Updates" page of a site. Automatic
          updates of these plugins run only while WP Manage runs.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <ul className="flex flex-col gap-1 text-sm">
          {github.plugins.map(({ name, version, error }) => (
            <li key={name}>
              {name}:{' '}
              <span className="text-muted-foreground">
                {version ? `version ${version}` : error}
              </span>
            </li>
          ))}
        </ul>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            save(token.trim())
          }}
        >
          <FieldGroup>
            <TextField
              label="GitHub token"
              type="password"
              autoComplete="new-password"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder={github.hasToken ? 'Saved' : undefined}
              hint={`Needed for ${closed.map(({ repository }) => repository).join(', ')}, which is private. Make a fine-grained token on GitHub for only that repository, with the permission "Contents: Read-only". It stays on this computer and is never sent to a site.`}
            />
            <ErrorNote>{error}</ErrorNote>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={busy !== null || !token.trim()}>
                {busy && <Spinner data-icon="inline-start" />}
                Save token
              </Button>
              {github.hasToken && (
                <ConfirmButton
                  type="button"
                  variant="outline"
                  disabled={busy !== null}
                  title="Remove the GitHub token?"
                  description="Private plugins then get no updates from this app. Installed plugins keep working."
                  confirmLabel="Remove"
                  onConfirm={() => save('')}
                >
                  Remove token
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
