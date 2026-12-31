import { useCallback } from 'react'
import type { SiteStatus, UpdateItem, UpdateJob } from '../shared/types'
import { api, useApi, usePolling } from './api'
import { formatCount } from './format'
import { updatablePlugins, updatableThemes } from './site-status'

export const BACKUP =
  'When an update breaks the site, this app puts the old files of that plugin, theme or WordPress back, but not the database. For that you need a backup: make one on the Backup page first, or turn on "Back up before every update" there.'

/** What an update of everything on a site would change, in words. */
export const describeUpdates = (status: SiteStatus) =>
  [
    updatablePlugins(status).length > 0 &&
      `${formatCount(updatablePlugins(status).length, 'plugin')}`,
    updatableThemes(status).length > 0 &&
      `${formatCount(updatableThemes(status).length, 'theme')}`,
    status.core.newVersion && `WordPress ${status.core.newVersion}`,
  ]
    .filter(Boolean)
    .join(', ')

/** What a running update does now, as seen from one site. */
export function describeJob(item?: UpdateItem) {
  if (!item) return 'Updating another site'
  return item.step ?? 'Preparing the update'
}

const PATH = '/updates'

/** The updates that run in the server, also when this page was closed meanwhile. */
export function useUpdateJob(onFinished: () => unknown) {
  const { result, setData } = useApi<UpdateJob | null>(PATH)
  const job = result && 'data' in result ? result.data : null
  const running = job !== null && job.finishedAt === null

  const update = useCallback(
    (next: UpdateJob | null) => {
      setData(next)
      if (next?.finishedAt) onFinished()
    },
    [setData, onFinished],
  )
  usePolling(PATH, running, update)

  return {
    job,
    running,
    /** `only` is one update, such as "core" or "theme:a". */
    start: async (siteIds: number[], only?: string) =>
      setData(await api<UpdateJob>('POST', PATH, { siteIds, only })),
  }
}
