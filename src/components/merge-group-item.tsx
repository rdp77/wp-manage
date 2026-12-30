import { Link } from '@tanstack/react-router'
import { cn } from 'cn'
import { useId, useState } from 'react'
import { api, useAction } from '@/api'
import { TextLink } from '@/components/links'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Spinner } from '@/components/ui/spinner'
import { formatCount } from '@/format'
import type { MergeablePost, MergeGroup } from '../../shared/types'

/** Asks Claude to complete the main post, before the others disappear from the site. */
const completionPrompt = (
  mainId: number,
  sourceIds: number[],
  additions: string,
) =>
  `Complete the post with ID ${mainId} with the important parts of the posts with ID ${sourceIds.join(', ')} that it does not have yet. ${additions} Write in the language of the post. Keep its title, its address, and the parts that are already good. Do not change other posts.`

export function MergeGroupItem({
  siteId,
  group,
  posts,
  onMerged,
}: {
  siteId: number
  group: MergeGroup
  posts: Map<number, MergeablePost>
  onMerged: () => unknown
}) {
  const [mainId, setMainId] = useState(group.mainId)
  const [skipped, setSkipped] = useState<number[]>([])
  const { busy, error, run } = useAction()
  const main = posts.get(mainId)
  const others = [group.mainId, ...group.otherIds]
    .filter((id) => id !== mainId)
    .flatMap((id) => posts.get(id) ?? [])
  const sourceIds = others
    .map(({ id }) => id)
    .filter((id) => !skipped.includes(id))
  if (!main) return null

  const merge = () =>
    run('merge', async () => {
      await api('POST', `/sites/${siteId}/merge-posts`, {
        targetId: main.id,
        sourceIds,
      })
      await onMerged()
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <TextLink href={main.url}>{main.title}</TextLink>
        </CardTitle>
        <CardDescription>
          Main post, {formatCount(main.words, 'word')}. {group.reason}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ul
          aria-label="Posts to merge into the main post"
          className="flex flex-col gap-3 text-sm"
        >
          {others.map((post) => (
            <OtherPost
              key={post.id}
              post={post}
              included={!skipped.includes(post.id)}
              disabled={busy !== null}
              onMakeMain={() => setMainId(post.id)}
              onChange={(included) =>
                setSkipped((all) =>
                  included
                    ? all.filter((id) => id !== post.id)
                    : [...all, post.id],
                )
              }
            />
          ))}
        </ul>
        {group.additions && (
          <p className="text-muted-foreground text-sm">
            Suggested content: {group.additions}
          </p>
        )}
        <ErrorNote>{error}</ErrorNote>
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        <ConfirmButton
          disabled={busy !== null || !sourceIds.length}
          title={`Merge ${formatCount(sourceIds.length, 'post')}?`}
          description={`The checked posts become drafts, and their addresses redirect to "${main.title}". Their content is not moved. You can undo this on this page.`}
          confirmLabel="Merge"
          onConfirm={merge}
        >
          {busy && <Spinner data-icon="inline-start" />}
          Merge ({sourceIds.length})
        </ConfirmButton>
        {sourceIds.length > 0 && (
          <Link
            to="/sites/$siteId/prompt"
            params={{ siteId: String(siteId) }}
            search={{
              draft: completionPrompt(mainId, sourceIds, group.additions),
            }}
            className={cn(buttonVariants({ variant: 'outline' }))}
          >
            Complete its content first
          </Link>
        )}
      </CardFooter>
    </Card>
  )
}

function OtherPost({
  post,
  included,
  disabled,
  onMakeMain,
  onChange,
}: {
  post: MergeablePost
  included: boolean
  disabled: boolean
  onMakeMain: () => void
  onChange: (included: boolean) => void
}) {
  const titleId = useId()
  return (
    <li className="flex items-start gap-3">
      <Checkbox
        className="mt-0.5"
        aria-labelledby={titleId}
        checked={included}
        disabled={disabled}
        onCheckedChange={onChange}
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span id={titleId}>
          <TextLink href={post.url}>{post.title}</TextLink>
        </span>
        <span className="text-muted-foreground">
          {formatCount(post.words, 'word')}
        </span>
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={onMakeMain}
      >
        Make main post<span className="sr-only">: {post.title}</span>
      </Button>
    </li>
  )
}
