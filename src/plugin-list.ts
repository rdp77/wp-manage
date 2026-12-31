import { useCallback, useMemo, useRef, useState } from 'react'
import { api, useAction } from './api'

type Query = { status: string; search: string; page: number }

/** Leaves out what is empty, so the server uses its default. */
export function withQuery(
  path: string,
  query: Record<string, string | number>,
) {
  const filled = Object.entries(query).filter(([, value]) => value !== '')
  return `${path}?${new URLSearchParams(filled.map(([name, value]) => [name, String(value)]))}`
}

/** Shows another part of a list that comes with the report of a plugin. */
export function usePluginList<T>(path: string, onChange: (result: T) => void) {
  const [query, setQuery] = useState<Query>({ status: '', search: '', page: 1 })
  const { busy, error, run } = useAction()
  const latest = useRef(0)
  const listPath = useMemo(() => withQuery(path, query), [path, query])

  const load = useCallback(
    async (from: string) => {
      const request = ++latest.current
      const result = await api<T>('GET', from)
      // An answer that comes late must not replace a newer one.
      if (request === latest.current) onChange(result)
    },
    [onChange],
  )
  return {
    query,
    /** Of the part that is shown, for polling. */
    listPath,
    loading: busy !== null,
    error,
    reload: () => load(listPath),
    /** A new filter starts at the first page. */
    show: (change: Partial<Query>) => {
      const next = { ...query, page: 1, ...change }
      setQuery(next)
      run('list', () => load(withQuery(path, next)))
    },
  }
}

/** Which rows of a list are chosen, by key. */
export function useSelection() {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  return {
    has: (key: string) => chosen.has(key),
    clear: () => setChosen(new Set()),
    /** Replaces the whole choice. */
    set: (keys: string[]) => setChosen(new Set(keys)),
    toggle: (key: string, checked: boolean) =>
      setChosen((before) => {
        const next = new Set(before)
        if (checked) next.add(key)
        else next.delete(key)
        return next
      }),
  }
}
