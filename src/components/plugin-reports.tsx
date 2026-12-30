import type { ReactNode } from 'react'
import { type Loaded, useApi } from '@/api'
import { ErrorNote } from '@/components/page'
import { SecurityReportView } from '@/components/security-report'
import { SeoReportView } from '@/components/seo-report'
import { ConnectorNotice } from '@/components/setup-notice'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type {
  PluginReport,
  SecurityReport,
  SeoReport,
  SiteView,
} from '../../shared/types'

const isMissing = (
  result: Loaded<PluginReport<unknown>>,
  what: 'connector' | 'plugin',
) =>
  result !== null &&
  'data' in result &&
  'missing' in result.data &&
  result.data.missing === what

/** Rank Math and All-In-One Security, for sites that have them. */
export function PluginReports({ site }: { site: SiteView }) {
  const seo = useApi<PluginReport<SeoReport>>(`/sites/${site.id}/seo`)
  const security = useApi<PluginReport<SecurityReport>>(
    `/sites/${site.id}/security`,
  )

  if (
    isMissing(seo.result, 'connector') ||
    isMissing(security.result, 'connector')
  )
    return (
      <ConnectorNotice
        feature="data Rank Math dan All-In-One Security"
        onRetry={() => {
          seo.reload()
          security.reload()
        }}
      />
    )

  return (
    <>
      <ReportCard title="SEO" plugin="Rank Math" result={seo.result}>
        {(report) => (
          <SeoReportView site={site} report={report} onChange={seo.setData} />
        )}
      </ReportCard>
      <ReportCard
        title="Keamanan"
        plugin="All-In-One Security"
        result={security.result}
      >
        {(report) => (
          <SecurityReportView
            site={site}
            report={report}
            onChange={security.setData}
          />
        )}
      </ReportCard>
    </>
  )
}

/** Shows nothing when the site does not have the plugin. */
function ReportCard<T>({
  title,
  plugin,
  result,
  children,
}: {
  title: string
  plugin: string
  result: Loaded<PluginReport<T>>
  children: (report: T) => ReactNode
}) {
  if (isMissing(result, 'plugin')) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>Dari plugin {plugin}.</CardDescription>
      </CardHeader>
      {result && 'data' in result && 'report' in result.data ? (
        children(result.data.report)
      ) : (
        <CardContent>
          {result && 'error' in result ? (
            <ErrorNote>{result.error}</ErrorNote>
          ) : (
            <div role="status" aria-label={`Memuat ${title}`}>
              <Skeleton className="h-24" />
            </div>
          )}
        </CardContent>
      )}
    </Card>
  )
}
