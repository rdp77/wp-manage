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
  { name: 'HP', width: 390, icon: SmartphoneIcon },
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
      aria-label="Pratinjau halaman"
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
          aria-label="Muat ulang pratinjau"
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
            title="Batalkan perubahan terakhir?"
            description="Claude mengembalikan halaman ini ke keadaan sebelum permintaan terakhirmu."
            confirmLabel="Batalkan perubahan"
            onConfirm={() =>
              onPrompt(
                `Batalkan semua perubahan dari permintaan terakhirku di halaman Elementor ID ${page.postId}.`,
              )
            }
          >
            Batalkan
          </ConfirmButton>
          <ConfirmButton
            size="sm"
            disabled={disabled || page.lastChange === 'publish'}
            title="Terbitkan halaman ini?"
            description="Halaman ini langsung bisa dilihat pengunjung situs."
            confirmLabel="Terbitkan"
            onConfirm={() =>
              onPrompt(`Terbitkan halaman Elementor ID ${page.postId}.`)
            }
          >
            {page.lastChange === 'publish' ? 'Sudah terbit' : 'Terbitkan'}
          </ConfirmButton>
        </div>
      </div>
      {!result && (
        <div role="status" aria-label="Memuat pratinjau" className="flex-1">
          <Skeleton className="h-full" />
        </div>
      )}
      {result && 'error' in result && <ErrorNote>{result.error}</ErrorNote>}
      {preview && (
        <>
          <ScaledFrame html={preview.html} width={device.width} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-foreground text-sm">
              Font dan ikon bisa sedikit berbeda dari aslinya.
            </p>
            <div className="flex flex-wrap gap-2">
              <ButtonLink href={preview.url}>Tampilan asli</ButtonLink>
              <ButtonLink href={preview.editUrl}>Editor Elementor</ButtonLink>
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
          title="Pratinjau halaman"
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
