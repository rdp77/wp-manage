import { useCallback } from 'react'
import type { SiteStatus, UpdateJob } from '../shared/types'
import { api, useApi, usePolling } from './api'
import { formatCount } from './format'
import { updatablePlugins } from './site-status'

export const BACKUP =
  'Make sure you have a backup of the site. This app only puts plugin files back by itself. For the rest, make one on the Backup page first.'

/** What an update of everything on a site would change, in words. */
export const describeUpdates = (status: SiteStatus) =>
  [
    updatablePlugins(status).length > 0 &&
      `${formatCount(updatablePlugins(status).length, 'plugin')}`,
    status.core.newVersion && `WordPress ${status.core.newVersion}`,
  ]
    .filter(Boolean)
    .join(' and ')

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
    start: async (siteIds: number[]) =>
      setData(await api<UpdateJob>('POST', PATH, { siteIds })),
  }
}
