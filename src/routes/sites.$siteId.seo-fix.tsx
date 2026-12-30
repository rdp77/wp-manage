import { createFileRoute, getRouteApi } from '@tanstack/react-router'
import { useState } from 'react'
import { api } from '@/api'
import { ConfirmButton, ErrorNote, Page } from '@/components/page'
import { SeoPostItem } from '@/components/seo-post-item'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty'
import { ItemGroup } from '@/components/ui/item'
import { Spinner } from '@/components/ui/spinner'
import { useSeoDrafts } from '@/seo-drafts'
import type { SeoPost } from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/seo-fix')({
  loader: ({ params }) =>
    api<{ posts: SeoPost[] }>('GET', `/sites/${params.siteId}/seo-posts`),
  component: SeoPage,
})
const siteRoute = getRouteApi('/sites/$siteId')

function SeoPage() {
  const site = siteRoute.useLoaderData()
  const { posts } = Route.useLoaderData()
  return (
    <Page
      title="Perbaiki SEO"
      description={`${site.name}. Claude menyiapkan judul dan deskripsi, kamu yang memeriksa dan menyimpan.`}
    >
      {posts.length ? (
        <SeoPosts key={site.id} siteId={site.id} posts={posts} />
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>Tidak ada skor rendah</EmptyTitle>
            <EmptyDescription>
              Semua konten yang sudah dinilai Rank Math punya skor di atas 80.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </Page>
  )
}

function SeoPosts({ siteId, posts }: { siteId: number; posts: SeoPost[] }) {
  const { drafts, saved, errors, busy, error, edit, suggest, save } =
    useSeoDrafts(siteId)
  const [selected, setSelected] = useState<number[]>([])

  const select = (id: number, on: boolean) =>
    setSelected((all) => (on ? [...all, id] : all.filter((one) => one !== id)))
  const chosen = posts.filter(({ id }) => selected.includes(id))
  const open = chosen.filter(({ id }) => !drafts[id])
  const ready = chosen.filter(({ id }) => drafts[id])
  const allSelected = selected.length === posts.length

  return (
    <>
      <p className="text-muted-foreground text-sm">
        {posts.length} konten dengan skor 80 ke bawah. Skor baru berubah setelah
        kontennya dibuka dan disimpan di editor WordPress. Usulan yang belum
        disimpan hilang kalau halaman ini ditutup.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={busy !== null}
          onClick={() =>
            setSelected(allSelected ? [] : posts.map(({ id }) => id))
          }
        >
          {allSelected ? 'Batal pilih' : 'Pilih semua'}
        </Button>
        <Button
          disabled={busy !== null || !open.length}
          onClick={() => suggest(open)}
        >
          {busy === 'suggest' && <Spinner data-icon="inline-start" />}
          Buat usulan ({open.length})
        </Button>
        <ConfirmButton
          disabled={busy !== null || !ready.length}
          title={`Simpan SEO ${ready.length} konten?`}
          description="Judul dan deskripsi yang lama diganti, dan langsung tampil di situsmu."
          confirmLabel="Simpan"
          onConfirm={() => save(ready.map(({ id }) => id))}
        >
          {busy === 'save' && <Spinner data-icon="inline-start" />}
          Simpan ({ready.length})
        </ConfirmButton>
      </div>
      <ErrorNote>{error}</ErrorNote>
      <ItemGroup>
        {posts.map((post) => (
          <SeoPostItem
            key={post.id}
            post={{ ...post, seo: saved[post.id] ?? post.seo }}
            draft={drafts[post.id]}
            saved={post.id in saved}
            error={errors[post.id]}
            selected={selected.includes(post.id)}
            disabled={busy !== null}
            onSelect={(on) => select(post.id, on)}
            onEdit={(draft) => edit(post.id, draft)}
          />
        ))}
      </ItemGroup>
    </>
  )
}
