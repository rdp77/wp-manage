import {
  createFileRoute,
  getRouteApi,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import { cn } from 'cn'
import { MessageSquareIcon } from 'lucide-react'
import { useState } from 'react'
import { api, useAction } from '@/api'
import { useChatRun } from '@/chat-run'
import { ChatHeader } from '@/components/chat-header'
import { ChatInput } from '@/components/chat-input'
import { ChatMessages } from '@/components/chat-messages'
import { ErrorNote } from '@/components/page'
import { PagePreview } from '@/components/page-preview'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { findElementorPage } from '@/elementor-page'
import type { ChatSummary, ChatView, ClaudeSettings } from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/prompt')({
  // `draft` is text that another page prepared. The user still has to send it.
  validateSearch: (search): { chat?: number; draft?: string } => ({
    ...(Number.isInteger(search.chat) && { chat: search.chat as number }),
    ...(typeof search.draft === 'string' && { draft: search.draft }),
  }),
  loaderDeps: ({ search }) => ({ chat: search.chat }),
  loader: async ({ params, deps }) => {
    const path = `/sites/${params.siteId}/chats`
    const [chats, chat, claude] = await Promise.all([
      api<ChatSummary[]>('GET', path),
      deps.chat ? api<ChatView>('GET', `${path}/${deps.chat}`) : null,
      api<ClaudeSettings>('GET', '/claude'),
    ])
    return { chats, chat, claude }
  },
  component: Prompt,
})
const siteRoute = getRouteApi('/sites/$siteId')

function Prompt() {
  const site = siteRoute.useLoaderData()
  const { chats, chat, claude } = Route.useLoaderData()
  const router = useRouter()
  const navigate = useNavigate()
  const path = `/sites/${site.id}/chats`

  const [draft, setDraft] = useState(Route.useSearch().draft ?? '')
  // Only on small screens: large ones show both.
  const [showPreview, setShowPreview] = useState(false)
  const { busy, error, run } = useAction()
  const {
    messages,
    liveText,
    error: runError,
    stop,
  } = useChatRun(site.id, chat)
  const running = chat?.running ?? false
  const page = findElementorPage(messages)

  const open = (chatId?: number) =>
    navigate({
      to: '/sites/$siteId/prompt',
      params: { siteId: String(site.id) },
      search: { chat: chatId },
    })

  /** Starts Claude in the server. The page then follows it by itself. */
  const send = (text: string, onSent?: () => void) => {
    if (!text || running || busy) return
    run('send', async () => {
      const { id } = chat ?? (await api<ChatSummary>('POST', path, { text }))
      await api('POST', `${path}/${id}/run`, { text })
      onSent?.()
      if (chat) await router.invalidate()
      else await open(id)
    })
  }

  const remove = () =>
    run('delete', async () => {
      await api('DELETE', `${path}/${chat?.id}`)
      await open()
    })

  return (
    <div
      className={cn(
        'mx-auto grid h-full max-w-3xl p-4',
        page &&
          'gap-4 lg:max-w-none lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]',
      )}
    >
      <div
        className={cn(
          'flex min-h-0 min-w-0 flex-col gap-4',
          page && showPreview && 'max-lg:hidden',
        )}
      >
        <ChatHeader
          site={site}
          chats={chats}
          open={chat !== null}
          running={running}
          onNew={() => open()}
          onDelete={remove}
          onPreview={page ? () => setShowPreview(true) : undefined}
        />
        <div className="min-h-0 flex-1">
          {chat ? (
            <ChatMessages
              key={chat.id}
              messages={messages}
              liveText={liveText}
            />
          ) : (
            <NoChat />
          )}
        </div>
        <ErrorNote>{error ?? runError}</ErrorNote>
        <ChatInput
          value={draft}
          model={claude.model ?? claude.defaultModel}
          running={running}
          disabled={busy !== null}
          onChange={setDraft}
          onSend={() => send(draft.trim(), () => setDraft(''))}
          onStop={() => run('stop', stop)}
        />
      </div>
      {page && (
        <div
          className={cn(
            'flex min-h-0 min-w-0 flex-col gap-3',
            !showPreview && 'max-lg:hidden',
          )}
        >
          <Button
            variant="outline"
            size="sm"
            className="self-start lg:hidden"
            onClick={() => setShowPreview(false)}
          >
            <MessageSquareIcon data-icon="inline-start" />
            Back to chat
          </Button>
          <div className="min-h-0 flex-1">
            <PagePreview
              siteId={site.id}
              page={page}
              disabled={running || busy !== null}
              onPrompt={(text) => {
                setShowPreview(false)
                send(text)
              }}
            />
          </div>
        </div>
      )}
    </div>
  )
}

function NoChat() {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <MessageSquareIcon />
        </EmptyMedia>
        <EmptyTitle>What do you want to change?</EmptyTitle>
        <EmptyDescription>
          For example “Create a Contact page with Elementor, save it as a
          draft”. Changes run on the site at once, without a confirmation.
          Claude goes on when you close this page.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
