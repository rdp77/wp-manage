import { useRouter } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import type { ChatMessage, ChatView } from '../shared/types'
import { api, chatEvents } from './api'

/**
 * Follows the run of a chat, which goes on in the server when this page closes.
 * Returns the messages with those of the run, and the reply that is still being written,
 * or null when nothing runs.
 */
export function useChatRun(siteId: number, chat: ChatView | null) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [saved, setSaved] = useState<ChatMessage[]>([])
  const [lost, setLost] = useState(false)
  const chatId = chat?.id
  const running = chat?.running ?? false
  const path = `/sites/${siteId}/chats/${chatId}`

  useEffect(() => {
    setText('')
    setSaved([])
    setLost(false)
    if (!running) return
    const left = new AbortController()
    async function follow() {
      let reply = ''
      for await (const event of chatEvents(`${path}/events`, left.signal)) {
        if (left.signal.aborted) return
        if (event.type === 'delta') reply += event.text
        else {
          reply = ''
          setSaved((all) => [...all, event.message])
        }
        setText(reply)
      }
      await router.invalidate()
    }
    follow().catch(() => {
      if (!left.signal.aborted) setLost(true)
    })
    return () => left.abort()
  }, [path, running, router])

  const messages = useMemo(() => {
    // A message that comes again has changed, and keeps its place.
    const byId = new Map<number, ChatMessage>()
    for (const message of [...(chat?.messages ?? []), ...saved])
      byId.set(message.id, message)
    return [...byId.values()]
  }, [chat, saved])

  return {
    messages,
    liveText: running && !lost ? text : null,
    error: lost
      ? 'The connection to the app server was lost. Reload this page to see the result.'
      : chat?.error,
    stop: () => api('POST', `${path}/stop`, {}),
  }
}
