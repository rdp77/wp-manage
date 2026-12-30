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
        <CardTitle>Atomic Editor Elementor</CardTitle>
        <CardDescription>
          Harus aktif supaya Claude bisa menyusun dan mengedit isi halaman
          Elementor lewat Prompt.
        </CardDescription>
        {editor && (
          <CardAction>
            <Badge variant={editor.active ? 'default' : 'outline'}>
              {editor.active ? 'Aktif' : 'Nonaktif'}
            </Badge>
          </CardAction>
        )}
      </CardHeader>
      {(!result || 'error' in result || error) && (
        <CardContent className="flex flex-col gap-4">
          {!result && (
            <div role="status" aria-label="Memuat status Atomic Editor">
              <Skeleton className="h-8" />
            </div>
          )}
          {result && 'error' in result && (
            <>
              <ErrorNote>{result.error}</ErrorNote>
              <Button variant="outline" className="self-start" onClick={reload}>
                Cek lagi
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
  const label = active ? 'Nonaktifkan' : 'Aktifkan'
  return (
    <ConfirmButton
      variant={active ? 'outline' : 'default'}
      disabled={busy}
      title={`${label} Atomic Editor?`}
      description={
        active
          ? 'Halaman yang dibuat dengan elemen Atomic bisa tampil rusak atau kosong untuk pengunjung. Claude juga tidak bisa lagi menyusun halaman Elementor.'
          : 'Ini mengubah pengaturan Elementor untuk seluruh situs. Sebaiknya backup situs dulu, lalu cek beranda sesudahnya.'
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
