import { useCallback, useEffect, useState } from 'react'
import type { RunEvent } from '../shared/types'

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
      'Koneksi ke server aplikasi terputus. Pastikan server masih berjalan. Kalau tadi sedang mengupdate, cek dulu versinya sebelum mengulang.',
    )
  })
  if (response.ok) return response
  const data = await response.json().catch(() => null)
  throw new Error(data?.message ?? `Server menjawab HTTP ${response.status}.`)
}

export async function api<T = unknown>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  return (await send(method, path, body)).json()
}

export async function* runChat(
  path: string,
  text: string,
  signal: AbortSignal,
): AsyncGenerator<RunEvent> {
  const response = await send('POST', path, { text }, signal)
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

/** Loads data after the page is shown. The result is null while loading. */
export function useApi<T>(path: string) {
  const [result, setResult] = useState<Loaded<T>>(null)
  const [attempt, setAttempt] = useState(0)

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt loads again
  useEffect(() => {
    let active = true
    setResult(null)
    api<T>('GET', path)
      .then(
        (data) => ({ data }),
        (cause) => ({ error: errorMessage(cause) }),
      )
      .then((loaded) => {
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
