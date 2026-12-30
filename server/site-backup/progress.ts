import { setTimeout as sleep } from 'node:timers/promises'
import type { BackupJob } from '../../shared/types.ts'
import { WordPressError } from '../wordpress.ts'

/** Tells the page how far the work is, and whether the user stopped it. */
export type Progress = {
  signal: AbortSignal
  step: (name: string, totalBytes?: number) => void
  add: (bytes: number) => void
  note: (text: string) => void
  /** From here on, stopping would leave the site half changed. */
  lock: () => void
}

export const progressOf = (job: BackupJob, signal: AbortSignal): Progress => ({
  signal,
  step: (name, totalBytes = 0) => {
    signal.throwIfAborted()
    Object.assign(job, { step: name, doneBytes: 0, totalBytes })
  },
  add: (bytes) => {
    job.doneBytes += bytes
  },
  note: (text) => job.notes.push(text),
  lock: () => {
    signal.throwIfAborted()
    job.canCancel = false
  },
})

const PAUSES = [2_000, 10_000, 30_000]

/** Tries again after a short pause, because hosting can fail for a moment. */
export async function withRetries<T>(
  run: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  for (const pause of PAUSES) {
    signal?.throwIfAborted()
    try {
      return await run()
    } catch (error) {
      // An error with a code is an answer of the site, which stays the same.
      if (!(error instanceof WordPressError) || error.code) throw error
      await sleep(pause, undefined, { signal })
    }
  }
  return run()
}
