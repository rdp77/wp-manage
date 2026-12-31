import { useRef, useState } from 'react'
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
  const shown = useRef(query)
  const listPath = withQuery(path, query)

  /** Loads what is shown now, also when that changed since an action began. */
  const reload = async () => {
    const request = ++latest.current
    const result = await api<T>('GET', withQuery(path, shown.current))
    // An answer that comes late must not replace a newer one.
    if (request === latest.current) onChange(result)
  }
  return {
    query,
    /** Of the part that is shown, for polling. */
    listPath,
    loading: busy !== null,
    error,
    reload,
    /** A new filter starts at the first page. */
    show: (change: Partial<Query>) => {
      const next = { ...query, page: 1, ...change }
      shown.current = next
      setQuery(next)
      run('list', reload)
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
