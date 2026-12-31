import type { SiteStatus, VulnerabilityReport } from '../shared/types'

export const updatablePlugins = ({ plugins }: SiteStatus) =>
  plugins.filter((plugin) => plugin.newVersion && plugin.canUpdate)

export const updatableThemes = ({ themes = [] }: SiteStatus) =>
  themes.filter((theme) => theme.newVersion && theme.canUpdate)

/** WordPress itself counts as one update. */
export const countUpdates = (status: SiteStatus) =>
  updatablePlugins(status).length +
  updatableThemes(status).length +
  Number(status.core.newVersion !== null)

/** A plugin, theme or WordPress itself, by its key in an update or a report. */
function findInstalled(
  { core, plugins, themes = [] }: SiteStatus,
  key: string,
) {
  if (key === 'core') return { ...core, canUpdate: true }
  return (
    plugins.find(({ file }) => key === `plugin:${file}`) ??
    themes.find(({ slug }) => key === `theme:${slug}`)
  )
}

/** The version that can be installed now, or null. */
export function findNewVersion(status: SiteStatus, key: string) {
  const item = findInstalled(status, key)
  return item?.canUpdate ? item.newVersion : null
}

/** Without what was updated or removed after the check. */
export const openProblems = (
  { items }: VulnerabilityReport,
  status?: SiteStatus | null,
) =>
  items.filter(
    ({ key, version }) =>
      !status || findInstalled(status, key)?.version === version,
  )
