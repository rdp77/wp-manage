import type { BackupJob } from '../shared/types'
import { api } from './api'
import { useJob } from './job'

const PATH = '/backup-job'

/** Follows the backup or restore in the server, which goes on when this page closes. */
export function useBackupJob(onFinished: () => unknown) {
  const { job, running, setJob } = useJob<BackupJob>(PATH, onFinished)

  return {
    job,
    running,
    start: async (path: string, body = {}) =>
      setJob(await api<BackupJob>('POST', path, body)),
    cancel: async () =>
      setJob(await api<BackupJob | null>('POST', `${PATH}/cancel`, {})),
  }
}
