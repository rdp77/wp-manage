import { api, useAction } from '@/api'
import { ConfirmButton, ErrorNote } from '@/components/page'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import type { TagArchives } from '../../shared/types'

export function TagArchivesCard({
  siteId,
  tags: { total, indexed },
  onChange,
}: {
  siteId: number
  tags: TagArchives
  onChange: () => unknown
}) {
  const { busy, error, run } = useAction()
  const change = () =>
    run('tags', async () => {
      await api('POST', `/sites/${siteId}/tag-archives`, { indexed: !indexed })
      await onChange()
    })
  const label = indexed ? 'Tutup dari Google' : 'Buka lagi untuk Google'

  return (
    <Card>
      <CardHeader>
        <CardTitle>Halaman tag</CardTitle>
        <CardDescription>
          {indexed
            ? `Google boleh memasukkan ${total} halaman tag. Isinya hanya daftar artikel, jadi biasanya lebih baik ditutup.`
            : `${total} halaman tag tertutup dari Google (noindex) dan tidak ada di sitemap.`}
        </CardDescription>
      </CardHeader>
      {error && (
        <CardContent>
          <ErrorNote>{error}</ErrorNote>
        </CardContent>
      )}
      <CardFooter>
        <ConfirmButton
          variant={indexed ? 'default' : 'outline'}
          disabled={busy !== null}
          title={`${label}?`}
          description={
            indexed
              ? 'Semua halaman tag diberi noindex dan keluar dari sitemap. Pengunjung tetap bisa membukanya. Google butuh beberapa minggu untuk mengeluarkannya.'
              : 'Halaman tag boleh masuk Google lagi dan kembali ke sitemap.'
          }
          confirmLabel={label}
          onConfirm={change}
        >
          {busy && <Spinner data-icon="inline-start" />}
          {label}
        </ConfirmButton>
      </CardFooter>
    </Card>
  )
}
