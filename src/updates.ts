import { useCallback } from 'react'
import type { SiteStatus, UpdateJob } from '../shared/types'
import { api, useApi, usePolling } from './api'
import { updatablePlugins } from './site-status'

export const BACKUP =
  'Pastikan backup situs sudah ada. Aplikasi ini hanya mengembalikan file plugin secara otomatis. Untuk yang lain, buat dulu di menu Backup.'

/** What an update of everything on a site would change, in words. */
export const describeUpdates = (status: SiteStatus) =>
  [
    updatablePlugins(status).length > 0 &&
      `${updatablePlugins(status).length} plugin`,
    status.core.newVersion && `WordPress ${status.core.newVersion}`,
  ]
    .filter(Boolean)
    .join(' dan ')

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
