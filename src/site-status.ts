import type { SiteStatus } from '../shared/types'

export const updatablePlugins = ({ plugins }: SiteStatus) =>
  plugins.filter((plugin) => plugin.newVersion && plugin.canUpdate)

/** WordPress itself counts as one update. */
export const countUpdates = (status: SiteStatus) =>
  updatablePlugins(status).length + Number(status.core.newVersion !== null)
