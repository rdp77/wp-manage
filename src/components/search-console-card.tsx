import { useState } from 'react'
import { useApi } from '@/api'
import { ButtonLink } from '@/components/links'
import { ErrorNote } from '@/components/page'
import { SearchConsoleReport } from '@/components/search-console-report'
import { ConnectorNotice, SetupNotice } from '@/components/setup-notice'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import type { SearchResult, SiteView } from '../../shared/types'

export function SearchConsoleCard({ sites }: { sites: SiteView[] }) {
  const [chosen, setChosen] = useState<number | null>(null)
  const site = sites.find(({ id }) => id === chosen) ?? sites[0]
  return (
    <Card>
      <CardHeader>
        <CardTitle>Google Search Console</CardTitle>
        <CardDescription>
          Performa di pencarian Google, lewat plugin Site Kit by Google.
        </CardDescription>
        {sites.length > 1 && (
          <CardAction>
            <NativeSelect
              aria-label="Situs untuk Search Console"
              value={site.id}
              onChange={(event) => setChosen(Number(event.target.value))}
            >
              {sites.map(({ id, name }) => (
                <NativeSelectOption key={id} value={id}>
                  {name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        <Search key={site.id} site={site} />
      </CardContent>
    </Card>
  )
}

function Search({ site }: { site: SiteView }) {
  const { result, reload } = useApi<SearchResult>(
    `/sites/${site.id}/search-console`,
  )
  if (!result)
    return (
      <div role="status" aria-label="Memuat Search Console">
        <Skeleton className="h-64" />
      </div>
    )
  if ('error' in result)
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorNote>{result.error}</ErrorNote>
        <Button variant="outline" onClick={reload}>
          Coba lagi
        </Button>
      </div>
    )
  if ('report' in result.data)
    return <SearchConsoleReport {...result.data.report} />

  switch (result.data.missing) {
    case 'connector':
      return <ConnectorNotice feature="data Search Console" onRetry={reload} />
    case 'site-kit':
      return (
        <SetupNotice
          title="Site Kit by Google belum aktif"
          action={
            <ButtonLink
              variant="default"
              href={`${site.url}/wp-admin/plugin-install.php?s=google-site-kit&tab=search&type=term`}
            >
              Buka wp-admin
            </ButtonLink>
          }
          onRetry={reload}
        >
          Pasang dan aktifkan plugin Site Kit by Google di situs ini, lalu
          hubungkan akun Google-mu.
        </SetupNotice>
      )
    case 'google-account':
      return (
        <SetupNotice
          title="Akun Google belum terhubung"
          action={
            <ButtonLink
              variant="default"
              href={`${site.url}/wp-admin/admin.php?page=googlesitekit-splash`}
            >
              Buka Site Kit
            </ButtonLink>
          }
          onRetry={reload}
        >
          Login ke wp-admin sebagai {site.username}, lalu hubungkan akun Google
          di Site Kit. Setiap user WordPress punya sambungan sendiri.
        </SetupNotice>
      )
  }
}
