import type { ReactNode } from 'react'
import { useApi } from '@/api'
import { ButtonLink } from '@/components/links'
import { isMissing, ReportCard } from '@/components/report-card'
import { ConnectorNotice, SetupNotice } from '@/components/setup-notice'
import type { PluginReport, SiteView, Stored } from '../../shared/types'

/** The report of a plugin that its page cannot do without. */
export function RequiredPluginCard<T>({
  site,
  path,
  stored,
  plugin,
  purpose,
  installPath,
  title = plugin,
  description,
  children,
}: {
  site: SiteView
  /** The API route of the report, below the site. */
  path: string
  stored?: Stored<PluginReport<T>>
  plugin: string
  /** Shown when the plugin is missing. */
  purpose: string
  /** Where to get the plugin, below wp-admin. */
  installPath: string
  title?: string
  description: string
  children: (
    report: T,
    onChange: (result: PluginReport<T>) => void,
  ) => ReactNode
}) {
  const { result, reload, setData } = useApi<PluginReport<T>>(
    `/sites/${site.id}/${path}`,
    stored,
  )
  if (isMissing(result, 'connector'))
    return <ConnectorNotice feature={`${plugin} data`} onRetry={reload} />
  if (isMissing(result, 'plugin'))
    return (
      <SetupNotice
        title={`${plugin} is not active`}
        action={
          <ButtonLink href={`${site.url}/wp-admin/${installPath}`}>
            Open plugins in wp-admin
          </ButtonLink>
        }
        onRetry={reload}
      >
        {purpose}
      </SetupNotice>
    )
  return (
    <ReportCard title={title} description={description} result={result}>
      {(report) => children(report, setData)}
    </ReportCard>
  )
}
