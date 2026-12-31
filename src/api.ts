import { useCallback, useEffect, useEffectEvent, useState } from 'react'
import type { RunEvent, Stored } from '../shared/types'

async function send(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
) {
  const response = await fetch(`/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  }).catch((error) => {
    if (signal?.aborted) throw error
    throw new Error(
      'The connection to the app server was lost. Check that the server is running. If an update was running, check the version before you repeat it.',
    )
  })
  if (response.ok) return response
  const data = await response.json().catch(() => null)
  throw new Error(
    data?.message ?? `The server answered HTTP ${response.status}.`,
  )
}

export async function api<T = unknown>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  return (await send(method, path, body)).json()
}

/** What a running prompt does, until it ends. */
export async function* chatEvents(
  path: string,
  signal: AbortSignal,
): AsyncGenerator<RunEvent> {
  const response = await send('GET', path, undefined, signal)
  if (!response.body) return
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) return
    buffer += value
    const events = buffer.split('\n\n')
    buffer = events.pop() ?? ''
    for (const event of events)
      if (event.startsWith('data: ')) yield JSON.parse(event.slice(6))
  }
}

export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

/** Runs one action at a time and keeps its label and error for display. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function run(label: string, action: () => Promise<unknown>) {
    setBusy(label)
    setError(null)
    try {
      await action()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(null)
    }
  }
  return { busy, error, run }
}

export type Loaded<T> = { data: T } | { error: string } | null

export const load = <T>(path: string) =>
  api<T>('GET', path).then(
    (data) => ({ data }),
    (cause) => ({ error: errorMessage(cause) }),
  )

/**
 * Loads data after the page is shown. The result is null while loading, or
 * `stored` if there is an earlier one.
 */
export function useApi<T>(path: string, stored?: Stored<T>) {
  const earlier = stored ? { data: stored.data } : null
  const [result, setResult] = useState<Loaded<T>>(earlier)
  const [attempt, setAttempt] = useState(0)

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt loads again, a new stored result does not
  useEffect(() => {
    let active = true
    setResult(attempt === 0 ? earlier : null)
    load<T>(path).then((loaded) => {
      if (active) setResult(loaded)
    })
    return () => {
      active = false
    }
  }, [path, attempt])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  const setData = useCallback((data: T) => setResult({ data }), [])
  return { result, reload, setData }
}

const POLL_MS = 5000

/** Loads the data again every few seconds while something runs on the site. */
export function usePolling<T>(
  path: string,
  active: boolean,
  onData: (data: T) => void,
) {
  const tell = useEffectEvent(onData)
  useEffect(() => {
    if (!active) return
    let left = false
    let asking = false
    const timer = setInterval(async () => {
      // A slow site gets no second request before it answered the first.
      if (asking) return
      asking = true
      try {
        const data = await api<T>('GET', path)
        if (!left) tell(data)
      } catch {
        // The page keeps the last data when one try fails; the next one follows.
      } finally {
        asking = false
      }
    }, POLL_MS)
    return () => {
      left = true
      clearInterval(timer)
    }
  }, [path, active])
}
