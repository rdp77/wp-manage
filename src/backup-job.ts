import { useCallback } from 'react'
import type { BackupJob } from '../shared/types'
import { api, useApi, usePolling } from './api'

const PATH = '/backup-job'

/** Follows the backup or restore in the server, which goes on when this page closes. */
export function useBackupJob(onFinished: () => unknown) {
  const { result, setData } = useApi<BackupJob | null>(PATH)
  const job = result && 'data' in result ? result.data : null
  const running = job !== null && job.finishedAt === null

  const update = useCallback(
    (next: BackupJob | null) => {
      setData(next)
      if (next?.finishedAt) onFinished()
    },
    [setData, onFinished],
  )
  usePolling(PATH, running, update)

  return {
    job,
    running,
    start: async (path: string, body = {}) =>
      setData(await api<BackupJob>('POST', path, body)),
    cancel: async () =>
      setData(await api<BackupJob | null>('POST', `${PATH}/cancel`, {})),
  }
}
