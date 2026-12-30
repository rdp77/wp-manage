import { useApi } from '@/api'
import { GoogleNotice } from '@/components/google-notice'
import { ErrorNote } from '@/components/page'
import { SearchConsoleReport } from '@/components/search-console-report'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { SearchResult, SiteView, Stored } from '../../shared/types'

type Props = { site: SiteView; stored?: Stored<SearchResult> }

export function SearchConsoleCard(props: Props) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Google Search Console</CardTitle>
        <CardDescription>
          Performance in Google Search, through the Site Kit by Google plugin.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Search {...props} />
      </CardContent>
    </Card>
  )
}

function Search({ site, stored }: Props) {
  const { result, reload } = useApi<SearchResult>(
    `/sites/${site.id}/search-console`,
    stored,
  )
  if (!result)
    return (
      <div role="status" aria-label="Loading Search Console">
        <Skeleton className="h-64" />
      </div>
    )
  if ('error' in result)
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorNote>{result.error}</ErrorNote>
        <Button variant="outline" onClick={reload}>
          Try again
        </Button>
      </div>
    )
  if ('report' in result.data)
    return <SearchConsoleReport {...result.data.report} />

  return (
    <GoogleNotice
      site={site}
      missing={result.data.missing}
      feature="Search Console data"
      onRetry={reload}
    />
  )
}
