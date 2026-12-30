import { useApi } from '@/api'
import { isMissing, ReportCard } from '@/components/report-card'
import { SecurityReportView } from '@/components/security-report'
import { ConnectorNotice } from '@/components/setup-notice'
import { ShortsmithReportView } from '@/components/shortsmith-report'
import { TurnauReportView } from '@/components/turnau-report'
import type {
  Overview,
  PluginReport,
  SecurityReport,
  ShortsmithReport,
  SiteView,
  TurnauReport,
} from '../../shared/types'

/** Turnau, Shortsmith and All-In-One Security, for sites that have them. */
export function PluginReports({
  site,
  stored,
}: {
  site: SiteView
  stored: Overview[number]
}) {
  const path = `/sites/${site.id}`
  const security = useApi<PluginReport<SecurityReport>>(
    `${path}/security`,
    stored.security,
  )
  const turnau = useApi<PluginReport<TurnauReport>>(`${path}/turnau`)
  const shortsmith = useApi<PluginReport<ShortsmithReport>>(
    `${path}/shortsmith`,
  )

  // An older connector knows some of these plugins, but not all.
  const outdated = [
    { name: 'All-In-One Security', ...security },
    { name: 'Turnau', ...turnau },
    { name: 'Shortsmith', ...shortsmith },
  ].filter(({ result }) => isMissing(result, 'connector'))

  return (
    <>
      {outdated.length > 0 && (
        <ConnectorNotice
          feature={`data ${outdated.map(({ name }) => name).join(', ')}`}
          onRetry={() => {
            for (const { reload } of outdated) reload()
          }}
        />
      )}
      <ReportCard
        title="Turnau"
        description="Artikel dari daftar kata kunci."
        result={turnau.result}
      >
        {(report) => (
          <TurnauReportView
            site={site}
            report={report}
            onChange={turnau.setData}
          />
        )}
      </ReportCard>
      <ReportCard
        title="Shortsmith"
        description="Artikel dari YouTube Shorts."
        result={shortsmith.result}
      >
        {(report) => (
          <ShortsmithReportView
            site={site}
            report={report}
            onChange={shortsmith.setData}
          />
        )}
      </ReportCard>
      <ReportCard
        title="Keamanan"
        description="Dari plugin All-In-One Security."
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
