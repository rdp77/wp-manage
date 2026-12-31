import { type ReactNode, useEffect } from 'react'
import { api, useApi } from '@/api'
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
  version = 0,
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
  /** A higher number loads the report again. The cards stay, with what was typed in them. */
  version?: number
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
  useEffect(() => {
    if (!version) return
    // The page keeps the last report when this fails.
    api<PluginReport<T>>('GET', `/sites/${site.id}/${path}`).then(
      setData,
      () => {},
    )
  }, [version, site.id, path, setData])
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
      <ReportCard
        title={title}
        description={description}
        result={result}
        onRetry={reload}
      >
        {(report) => children(report, setData)}
      </ReportCard>
      {result &&
        'data' in result &&
        'report' in result.data &&
        after?.(result.data.report, setData)}
    </>
  )
}
