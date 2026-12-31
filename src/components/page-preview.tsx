import { MonitorIcon, RefreshCwIcon, SmartphoneIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useApi } from '@/api'
import { ButtonLink } from '@/components/links'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { ElementorPage } from '@/elementor-page'
import type { PagePreview as Preview } from '../../shared/types'

const DEVICES = [
  { name: 'Desktop', width: 1280, icon: MonitorIcon },
  { name: 'Phone', width: 390, icon: SmartphoneIcon },
]

/** Shows an Elementor page beside the chat, and asks Claude to publish or undo it. */
export function PagePreview({
  siteId,
  page,
  disabled,
  onPrompt,
}: {
  siteId: number
  page: ElementorPage
  disabled: boolean
  onPrompt: (text: string) => void
}) {
  const [device, setDevice] = useState(DEVICES[0])
  const { result, reload } = useApi<Preview>(
    `/sites/${siteId}/preview/${page.postId}?change=${page.changeId}`,
  )
  const preview = result && 'data' in result ? result.data : null
  return (
    <section
      aria-label="Page preview"
      className="flex h-full min-w-0 flex-col gap-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        {DEVICES.map((item) => (
          <Button
            key={item.name}
            variant={item === device ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={item === device}
            onClick={() => setDevice(item)}
          >
            <item.icon data-icon="inline-start" />
            {item.name}
          </Button>
        ))}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Reload preview"
          disabled={!result}
          onClick={reload}
        >
          <RefreshCwIcon />
        </Button>
        <div className="ml-auto flex flex-wrap gap-2">
          <ConfirmButton
            variant="outline"
            size="sm"
            disabled={disabled || page.lastChange !== 'edit'}
            title="Undo the last change?"
            description="Claude puts this page back to how it was before your last request."
            confirmLabel="Undo change"
            onConfirm={() =>
              onPrompt(
                `Undo all changes of my last request on the Elementor page with ID ${page.postId}.`,
              )
            }
          >
            Undo
          </ConfirmButton>
          <ConfirmButton
            size="sm"
            disabled={disabled || page.lastChange === 'publish'}
            title="Publish this page?"
            description="Visitors of the site can see this page at once."
            confirmLabel="Publish"
            onConfirm={() =>
              onPrompt(`Publish the Elementor page with ID ${page.postId}.`)
            }
          >
            {page.lastChange === 'publish' ? 'Published' : 'Publish'}
          </ConfirmButton>
        </div>
      </div>
      {!result && (
        <div role="status" aria-label="Loading the preview" className="flex-1">
          <Skeleton className="h-full" />
        </div>
      )}
      {result && 'error' in result && (
        <ErrorNote onRetry={reload}>{result.error}</ErrorNote>
      )}
      {preview && (
        <>
          <ScaledFrame html={preview.html} width={device.width} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-foreground text-sm">
              Fonts and icons can differ slightly from the real page.
            </p>
            <div className="flex flex-wrap gap-2">
              <ButtonLink href={preview.url}>Real page</ButtonLink>
              <ButtonLink href={preview.editUrl}>Elementor editor</ButtonLink>
            </div>
          </div>
        </>
      )}
    </section>
  )
}

/** Renders the page at the width of a device, and shrinks it to the room there is. */
function ScaledFrame({ html, width }: { html: string; width: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  useEffect(() => {
    if (!box.current) return
    const observer = new ResizeObserver(([{ contentRect }]) =>
      setRoom({ width: contentRect.width, height: contentRect.height }),
    )
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [])
  const scale = Math.min(1, room.width / width)
  return (
    <div
      ref={box}
      className="relative min-h-0 flex-1 overflow-hidden rounded-lg border"
    >
      {scale > 0 && (
        <iframe
          title="Page preview"
          // Without allow-same-origin: the page must not reach this app.
          sandbox="allow-scripts"
          srcDoc={html}
          className="absolute top-0 left-1/2 origin-top-left border-0"
          style={{
            width,
            height: room.height / scale,
            transform: `scale(${scale}) translateX(-50%)`,
          }}
        />
      )}
    </div>
  )
}
