import { useApi, usePolling } from './api'

/** Follows work in the server, which goes on when this page closes. */
export function useJob<T extends { finishedAt: string | null }>(
  path: string,
  onFinished: () => unknown,
) {
  const { result, setData: setJob } = useApi<T | null>(path)
  const job = result && 'data' in result ? result.data : null
  const running = job !== null && job.finishedAt === null

  usePolling<T | null>(path, running, (next) => {
    setJob(next)
    if (next?.finishedAt) onFinished()
  })
  return { job, running, setJob }
}
