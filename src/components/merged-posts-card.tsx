import { api, useAction } from '@/api'
import { ErrorNote } from '@/components/page'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import type { MergeOverview } from '../../shared/types'

/** Shows nothing while no post was merged. */
export function MergedPostsCard({
  siteId,
  merged,
  onRestored,
}: {
  siteId: number
  merged: MergeOverview['merged']
  onRestored: () => unknown
}) {
  const { busy, error, run } = useAction()
  if (!merged.length) return null
  const restore = (id: number) =>
    run(String(id), async () => {
      await api('POST', `/sites/${siteId}/restore-post`, { id })
      await onRestored()
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Already merged</CardTitle>
        <CardDescription>
          These posts are drafts now, and their addresses redirect. Restore one
          to publish it at its old address again.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ErrorNote>{error}</ErrorNote>
        <ul className="flex flex-col gap-3 text-sm">
          {merged.map(({ id, title, targetTitle }) => (
            <li
              key={id}
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <span className="flex min-w-0 flex-col">
                <span className="wrap-anywhere">{title}</span>
                <span className="wrap-anywhere text-muted-foreground">
                  Redirects to {targetTitle}
                </span>
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={busy !== null}
                onClick={() => restore(id)}
              >
                {busy === String(id) && <Spinner data-icon="inline-start" />}
                Restore<span className="sr-only"> {title}</span>
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
