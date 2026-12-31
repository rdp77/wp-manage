import { createFileRoute, getRouteApi, useRouter } from '@tanstack/react-router'
import { api, useAction } from '@/api'
import { MergeGroupItem } from '@/components/merge-group-item'
import { MergedPostsCard } from '@/components/merged-posts-card'
import { ErrorNote, Page } from '@/components/page'
import { TagArchivesCard } from '@/components/tag-archives-card'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import { formatCount } from '@/format'
import type { MergeOverview, TagArchives } from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/cleanup')({
  loader: async ({ params: { siteId } }) => {
    const [overview, tags] = await Promise.all([
      api<MergeOverview>('GET', `/sites/${siteId}/merge-posts`),
      api<TagArchives>('GET', `/sites/${siteId}/tag-archives`),
    ])
    return { overview, tags }
  },
  component: CleanupPage,
})
const siteRoute = getRouteApi('/sites/$siteId')

function CleanupPage() {
  const site = siteRoute.useLoaderData()
  const { overview, tags } = Route.useLoaderData()
  const router = useRouter()
  const { busy, error, run } = useAction()
  const reload = () => router.invalidate()

  const { posts, merged, groups } = overview
  const byId = new Map(posts.map((post) => [post.id, post]))
  const search = () =>
    run('search', async () => {
      await api('POST', `/sites/${site.id}/merge-suggestions`, {})
      await reload()
    })

  return (
    <Page
      title="Tidy up content"
      description={`${site.name}. Keeps pages from competing with each other in Google.`}
    >
      <TagArchivesCard siteId={site.id} tags={tags} onChange={reload} />
      <Card>
        <CardHeader>
          <CardTitle>Similar posts</CardTitle>
          <CardDescription>
            {describeGroups(posts.length, groups)}
          </CardDescription>
        </CardHeader>
        {(busy || error) && (
          <CardContent>
            <p role="status" className="text-muted-foreground text-sm">
              {busy && 'Claude is reading all posts. This takes a few minutes.'}
            </p>
            <ErrorNote>{error}</ErrorNote>
          </CardContent>
        )}
        <CardFooter>
          <Button
            variant={groups ? 'outline' : 'default'}
            disabled={busy !== null}
            onClick={search}
          >
            {busy && <Spinner data-icon="inline-start" />}
            {groups ? 'Search again' : 'Search with Claude'}
          </Button>
        </CardFooter>
      </Card>
      {groups?.map((group) => (
        <MergeGroupItem
          key={[group.mainId, ...group.otherIds].join()}
          siteId={site.id}
          group={group}
          posts={byId}
          onMerged={reload}
        />
      ))}
      <MergedPostsCard siteId={site.id} merged={merged} onRestored={reload} />
    </Page>
  )
}

function describeGroups(total: number, groups: MergeOverview['groups']) {
  if (!groups)
    return `Claude looks for posts that answer the same search among ${formatCount(total, 'post')}. Nothing changes until you approve it.`
  if (!groups.length)
    return `No proposals left for the ${formatCount(total, 'published post')}.`
  const others = groups.reduce((sum, { otherIds }) => sum + otherIds.length, 0)
  return `${formatCount(groups.length, 'group')}. Merging them all turns ${formatCount(total, 'post')} into ${total - others}.`
}
