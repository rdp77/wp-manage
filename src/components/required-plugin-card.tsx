import type { ReactNode } from 'react'
import { useApi } from '@/api'
import { MissingPlugin } from '@/components/missing-plugin'
import { isMissing, ReportCard } from '@/components/report-card'
import { ConnectorNotice } from '@/components/setup-notice'
import type { PluginReport, SiteView, Stored } from '../../shared/types'

type Render<T> = (
  report: T,
  onChange: (result: PluginReport<T>) => void,
) => ReactNode

/** The report of a plugin that its page cannot do without. */
export function RequiredPluginCard<T>({
  site,
  path,
  stored,
  plugin,
  mainFile,
  purpose,
  installPath,
  title = plugin,
  description,
  after,
  children,
}: {
  site: SiteView
  /** The API route of the report, below the site. */
  path: string
  stored?: Stored<PluginReport<T>>
  plugin: string
  /** The PHP file of the plugin, without its folder. */
  mainFile: string
  /** Shown when the plugin is missing. */
  purpose: string
  /** Where to get the plugin, below wp-admin. Without it, the Updates page installs it. */
  installPath?: string
  title?: string
  description: string
  /** More cards, below the report. */
  after?: Render<T>
  children: Render<T>
}) {
  const { result, reload, setData } = useApi<PluginReport<T>>(
    `/sites/${site.id}/${path}`,
    stored,
  )
  if (isMissing(result, 'connector'))
    return <ConnectorNotice feature={`${plugin} data`} onRetry={reload} />
  if (isMissing(result, 'plugin'))
    return (
      <MissingPlugin
        site={site}
        plugin={plugin}
        mainFile={mainFile}
        purpose={purpose}
        installPath={installPath}
        onRetry={reload}
      />
    )
  return (
    <>
      <ReportCard title={title} description={description} result={result}>
        {(report) => children(report, setData)}
      </ReportCard>
      {result &&
        'data' in result &&
        'report' in result.data &&
        after?.(result.data.report, setData)}
    </>
  )
}
