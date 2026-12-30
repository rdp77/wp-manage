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
import { formatNumber } from '@/format'
import type { MergeablePost, MergeGroup } from '../../shared/types'

/** Asks Claude to complete the main post, before the others disappear from the site. */
const completionPrompt = (
  mainId: number,
  sourceIds: number[],
  additions: string,
) =>
  `Lengkapi artikel ID ${mainId} dengan bagian penting dari artikel ID ${sourceIds.join(', ')} yang belum ada di sana. ${additions} Pertahankan judul, alamat, dan isi yang sudah bagus. Jangan ubah artikel lainnya.`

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
          Artikel utama, {formatNumber(main.words)} kata. {group.reason}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ul
          aria-label="Artikel yang digabung ke artikel utama"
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
            Saran isi: {group.additions}
          </p>
        )}
        <ErrorNote>{error}</ErrorNote>
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        <ConfirmButton
          disabled={busy !== null || !sourceIds.length}
          title={`Gabungkan ${sourceIds.length} artikel?`}
          description={`Artikel yang dicentang jadi draf, dan alamatnya dialihkan ke "${main.title}". Isinya tidak ikut dipindahkan. Bisa dikembalikan lewat halaman ini.`}
          confirmLabel="Gabungkan"
          onConfirm={merge}
        >
          {busy && <Spinner data-icon="inline-start" />}
          Gabungkan ({sourceIds.length})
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
            Lengkapi isinya dulu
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
          {formatNumber(post.words)} kata
        </span>
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={onMakeMain}
      >
        Jadikan utama<span className="sr-only">: {post.title}</span>
      </Button>
    </li>
  )
}
