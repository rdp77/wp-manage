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
import { formatCount } from '@/format'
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
  const label = indexed ? 'Close to Google' : 'Open to Google again'

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tag pages</CardTitle>
        <CardDescription>
          {indexed
            ? `Google may include ${formatCount(total, 'tag page')}. They only list posts, so closing them is usually better.`
            : `${formatCount(total, 'tag page')} closed to Google (noindex) and left out of the sitemap.`}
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
              ? 'All tag pages get noindex and leave the sitemap. Visitors can still open them. Google needs a few weeks to remove them.'
              : 'Tag pages may appear in Google again and return to the sitemap.'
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
