import { useState } from 'react'
import type { SeoFields, SeoPost, SeoSuggestion } from '../shared/types'
import { api, errorMessage, useAction } from './api'

/** Claude reads a few posts at a time, so the first proposals show up soon. */
const BATCH = 5

const without = <T>(record: Record<number, T>, id: number) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => +key !== id))

/** The proposals of Claude, and what the user does with them. */
export function useSeoDrafts(siteId: number) {
  const [drafts, setDrafts] = useState<Record<number, SeoFields>>({})
  const [saved, setSaved] = useState<Record<number, SeoFields>>({})
  const [errors, setErrors] = useState<Record<number, string>>({})
  const { busy, error, run } = useAction()

  const edit = (id: number, draft: SeoFields) =>
    setDrafts((all) => ({ ...all, [id]: draft }))

  const suggest = (posts: SeoPost[]) =>
    run('suggest', async () => {
      for (let start = 0; start < posts.length; start += BATCH) {
        const postIds = posts.slice(start, start + BATCH).map(({ id }) => id)
        const suggestions = await api<SeoSuggestion[]>(
          'POST',
          `/sites/${siteId}/seo-suggestions`,
          { postIds },
        )
        for (const { postId, ...draft } of suggestions) edit(postId, draft)
      }
    })

  /** One post that fails does not stop the others. */
  const save = (ids: number[]) =>
    run('save', async () => {
      for (const id of ids) {
        setErrors((all) => without(all, id))
        try {
          await api('POST', `/sites/${siteId}/seo-fields`, {
            postId: id,
            ...drafts[id],
          })
          setSaved((all) => ({ ...all, [id]: drafts[id] }))
          setDrafts((all) => without(all, id))
        } catch (cause) {
          setErrors((all) => ({ ...all, [id]: errorMessage(cause) }))
        }
      }
    })

  return { drafts, saved, errors, busy, error, edit, suggest, save }
}
