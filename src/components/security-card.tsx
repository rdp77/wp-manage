import { useApi } from '@/api'
import { isMissing, ReportCard } from '@/components/report-card'
import { SecurityReportView } from '@/components/security-report'
import { ConnectorNotice } from '@/components/setup-notice'
import type {
  PluginReport,
  SecurityReport,
  SiteView,
  Stored,
} from '../../shared/types'

/** All-In-One Security, for sites that have it. */
export function SecurityCard({
  site,
  stored,
}: {
  site: SiteView
  stored?: Stored<PluginReport<SecurityReport>>
}) {
  const { result, reload, setData } = useApi<PluginReport<SecurityReport>>(
    `/sites/${site.id}/security`,
    stored,
  )
  if (isMissing(result, 'connector'))
    return (
      <ConnectorNotice feature="All-In-One Security data" onRetry={reload} />
    )
  return (
    <ReportCard
      title="Security"
      description="From the All-In-One Security plugin."
      result={result}
      onRetry={reload}
    >
      {(report) => (
        <SecurityReportView site={site} report={report} onChange={setData} />
      )}
    </ReportCard>
  )
}
