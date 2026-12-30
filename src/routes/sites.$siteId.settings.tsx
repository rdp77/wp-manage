import {
  createFileRoute,
  getRouteApi,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import { useState } from 'react'
import { api, useAction } from '@/api'
import { AtomicEditorCard } from '@/components/atomic-editor-card'
import { ConfirmButton, ErrorNote, Page } from '@/components/page'
import { SiteForm } from '@/components/site-form'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import { formatCount } from '@/format'

export const Route = createFileRoute('/sites/$siteId/settings')({
  component: Settings,
})
const siteRoute = getRouteApi('/sites/$siteId')

function Settings() {
  const site = siteRoute.useLoaderData()
  const router = useRouter()
  const navigate = useNavigate()
  const [saved, setSaved] = useState(false)
  const [tools, setTools] = useState<string[] | null>(null)
  const { busy, error, run } = useAction()

  const checkMcp = () => {
    setTools(null)
    run('tools', async () =>
      setTools(await api<string[]>('GET', `/sites/${site.id}/tools`)),
    )
  }
  const remove = () =>
    run('delete', async () => {
      await api('DELETE', `/sites/${site.id}`)
      await navigate({ to: '/' })
      await router.invalidate()
    })

  return (
    <Page title="Settings" description={site.name}>
      <ErrorNote>{error}</ErrorNote>
      <Card>
        <CardHeader>
          <CardTitle>MCP connection</CardTitle>
          <CardDescription>What the AI can do on this site.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Button
            variant="outline"
            className="self-start"
            disabled={busy !== null}
            onClick={checkMcp}
          >
            {busy === 'tools' && <Spinner data-icon="inline-start" />}
            Check MCP connection
          </Button>
          <div role="status" className="flex flex-col gap-3 empty:hidden">
            {tools && (
              <>
                <p>
                  Connected, {formatCount(tools.length, 'tool')} available.{' '}
                  {tools.some((tool) => /elementor|emcp/.test(tool))
                    ? 'Elementor tools found.'
                    : 'Elementor tools are not active.'}
                </p>
                <ul className="flex max-h-60 flex-wrap gap-1.5 overflow-y-auto">
                  {tools.map((tool) => (
                    <li key={tool}>
                      <Badge variant="secondary">{tool}</Badge>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      <AtomicEditorCard siteId={site.id} />

      <Card>
        <CardHeader>
          <CardTitle>Site details</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <SiteForm
            key={site.id}
            site={site}
            onSaved={async () => {
              await router.invalidate()
              setSaved(true)
            }}
          />
          <p role="status" className="empty:hidden">
            {saved && 'Saved.'}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Remove from the app</CardTitle>
          <CardDescription>
            The WordPress site does not change. The prompt history and the
            password stored in this app are deleted. The backup files of the
            site stay.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ConfirmButton
            variant="destructive"
            disabled={busy !== null}
            title={`Remove ${site.name}?`}
            description="The prompt history of this site is deleted too. This cannot be undone."
            confirmLabel="Remove site"
            destructive
            onConfirm={remove}
          >
            Remove site
          </ConfirmButton>
        </CardContent>
      </Card>
    </Page>
  )
}
