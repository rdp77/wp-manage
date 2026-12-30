import { api, useAction, useApi } from '@/api'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import type { AtomicEditor } from '../../shared/types'

/** Turns the editor on that Claude needs to design Elementor pages. */
export function AtomicEditorCard({ siteId }: { siteId: number }) {
  const path = `/sites/${siteId}/atomic-editor`
  const { result, reload, setData } = useApi<AtomicEditor>(path)
  const { busy, error, run } = useAction()
  const editor = result && 'data' in result ? result.data : null

  const change = (active: boolean) =>
    run('change', async () =>
      setData(await api<AtomicEditor>('POST', path, { active })),
    )

  return (
    <Card>
      <CardHeader>
        <CardTitle>Elementor Atomic Editor</CardTitle>
        <CardDescription>
          Must be on before Claude can build and edit Elementor pages through
          Prompt.
        </CardDescription>
        {editor && (
          <CardAction>
            <Badge variant={editor.active ? 'default' : 'outline'}>
              {editor.active ? 'On' : 'Off'}
            </Badge>
          </CardAction>
        )}
      </CardHeader>
      {(!result || 'error' in result || error) && (
        <CardContent className="flex flex-col gap-4">
          {!result && (
            <div role="status" aria-label="Loading the Atomic Editor status">
              <Skeleton className="h-8" />
            </div>
          )}
          {result && 'error' in result && (
            <>
              <ErrorNote>{result.error}</ErrorNote>
              <Button variant="outline" className="self-start" onClick={reload}>
                Check again
              </Button>
            </>
          )}
          <ErrorNote>{error}</ErrorNote>
        </CardContent>
      )}
      {editor && (
        <CardFooter>
          <ChangeButton
            active={editor.active}
            busy={busy !== null}
            onChange={change}
          />
        </CardFooter>
      )}
    </Card>
  )
}

function ChangeButton({
  active,
  busy,
  onChange,
}: {
  active: boolean
  busy: boolean
  onChange: (active: boolean) => void
}) {
  const label = active ? 'Turn off' : 'Turn on'
  return (
    <ConfirmButton
      variant={active ? 'outline' : 'default'}
      disabled={busy}
      title={`${label} Atomic Editor?`}
      description={
        active
          ? 'Pages built with Atomic elements can look broken or empty to visitors. Claude can no longer build Elementor pages either.'
          : 'This changes the Elementor settings of the whole site. Back up the site first, and check the home page afterwards.'
      }
      confirmLabel={label}
      destructive={active}
      onConfirm={() => onChange(!active)}
    >
      {busy && <Spinner data-icon="inline-start" />}
      {label}
    </ConfirmButton>
  )
}
