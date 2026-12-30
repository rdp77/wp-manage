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
import { formatCount } from '@/format'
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
      title="Fix SEO"
      description={`${site.name}. Claude prepares titles and descriptions, you check and save them.`}
    >
      {posts.length ? (
        <SeoPosts key={site.id} siteId={site.id} posts={posts} />
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No low scores</EmptyTitle>
            <EmptyDescription>
              All content that Rank Math has scored is above 80.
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
        {formatCount(posts.length, 'post')} with a score of 80 or less. A score
        changes only after the content is opened and saved in the WordPress
        editor. Proposals you have not saved are lost when you close this page.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={busy !== null}
          onClick={() =>
            setSelected(allSelected ? [] : posts.map(({ id }) => id))
          }
        >
          {allSelected ? 'Clear selection' : 'Select all'}
        </Button>
        <Button
          disabled={busy !== null || !open.length}
          onClick={() => suggest(open)}
        >
          {busy === 'suggest' && <Spinner data-icon="inline-start" />}
          Propose texts ({open.length})
        </Button>
        <ConfirmButton
          disabled={busy !== null || !ready.length}
          title={`Save the SEO of ${formatCount(ready.length, 'post')}?`}
          description="The old titles and descriptions are replaced, and the new ones are live on your site at once."
          confirmLabel="Save"
          onConfirm={() => save(ready.map(({ id }) => id))}
        >
          {busy === 'save' && <Spinner data-icon="inline-start" />}
          Save ({ready.length})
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
