import { useCallback } from 'react'
import type { DatabaseJob } from '../shared/types'
import { api, useApi, usePolling } from './api'

/** What the general cleanup finds, by its name in the plugin. */
const CLEANUP: Record<string, string> = {
  revisions: 'Old versions of posts',
  auto_drafts: 'Automatic drafts',
  trashed_posts: 'Posts in the trash',
  unapproved_comments: 'Comments waiting for approval',
  spam_comments: 'Spam comments',
  trashed_comments: 'Comments in the trash',
  pingbacks: 'Pingbacks',
  trackbacks: 'Trackbacks',
  expired_transients: 'Expired transients',
  tables_to_optimize: 'Tables to optimize',
  tables_to_repair: 'Tables to repair',
  oembed_caches: 'Cached embeds',
  unused_postmeta: 'Post meta without a post',
  unused_commentmeta: 'Comment meta without a comment',
  unused_usermeta: 'User meta without a user',
  unused_termmeta: 'Term meta without a term',
  unused_relationships: 'Categories and tags of deleted posts',
  duplicated_postmeta: 'Duplicate post meta',
  duplicated_commentmeta: 'Duplicate comment meta',
  duplicated_usermeta: 'Duplicate user meta',
  duplicated_termmeta: 'Duplicate term meta',
}

export const describeKind = (kind: string) => {
  const text = kind.replaceAll('_', ' ')
  return CLEANUP[kind] ?? text[0].toUpperCase() + text.slice(1)
}

/** The frequencies of the plugin, such as "adbc_weekly". */
export const describeFrequency = (frequency: string) => {
  const name = frequency.replace(/^adbc_/, '')
  if (name === 'twicedaily') return 'Twice a day'
  return name[0].toUpperCase() + name.slice(1)
}

/** Follows a cleanup in the server, which goes on when this page closes. */
export function useDatabaseJob(siteId: number, onFinished: () => unknown) {
  const base = `/sites/${siteId}/database-cleaner`
  const { result, setData } = useApi<DatabaseJob | null>(`${base}/job`)
  const job = result && 'data' in result ? result.data : null
  const running = job !== null && job.finishedAt === null

  const update = useCallback(
    (next: DatabaseJob | null) => {
      setData(next)
      if (next?.finishedAt) onFinished()
    },
    [setData, onFinished],
  )
  usePolling(`${base}/job`, running, update)

  return {
    job,
    running,
    start: async (action: 'purge' | 'action', body: object) =>
      setData(await api<DatabaseJob>('POST', `${base}/${action}`, body)),
  }
}

export type DatabaseWork = ReturnType<typeof useDatabaseJob>
