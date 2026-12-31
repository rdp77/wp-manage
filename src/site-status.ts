import type { SiteStatus } from '../shared/types'

export const updatablePlugins = ({ plugins }: SiteStatus) =>
  plugins.filter((plugin) => plugin.newVersion && plugin.canUpdate)

export const updatableThemes = ({ themes = [] }: SiteStatus) =>
  themes.filter((theme) => theme.newVersion && theme.canUpdate)

/** WordPress itself counts as one update. */
export const countUpdates = (status: SiteStatus) =>
  updatablePlugins(status).length +
  updatableThemes(status).length +
  Number(status.core.newVersion !== null)
