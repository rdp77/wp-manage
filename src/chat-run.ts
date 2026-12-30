import { useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import type { ChatView } from '../shared/types'
import { api, chatEvents } from './api'

/**
 * Follows the run of a chat, which goes on in the server when this page closes.
 * Returns the reply that is still being written, or null when nothing runs.
 */
export function useChatRun(siteId: number, chat: ChatView | null) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [lost, setLost] = useState(false)
  const chatId = chat?.id
  const running = chat?.running ?? false
  const path = `/sites/${siteId}/chats/${chatId}`

  useEffect(() => {
    setText('')
    setLost(false)
    if (!running) return
    const left = new AbortController()
    async function follow() {
      let reply = ''
      for await (const event of chatEvents(`${path}/events`, left.signal)) {
        if (event.type === 'delta') reply += event.text
        else {
          await router.invalidate()
          reply = ''
        }
        if (!left.signal.aborted) setText(reply)
      }
      await router.invalidate()
    }
    follow().catch(() => {
      if (!left.signal.aborted) setLost(true)
    })
    return () => left.abort()
  }, [path, running, router])

  return {
    liveText: running && !lost ? text : null,
    error: lost
      ? 'Koneksi ke server aplikasi terputus. Muat ulang halaman ini untuk melihat hasilnya.'
      : chat?.error,
    stop: () => api('POST', `${path}/stop`, {}),
  }
}
