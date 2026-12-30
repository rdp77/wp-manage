import {
  createFileRoute,
  getRouteApi,
  Link,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import {
  ArrowUpIcon,
  HistoryIcon,
  MessageSquareIcon,
  PlusIcon,
  SquareIcon,
  Trash2Icon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, errorMessage, runChat } from '@/api'
import { ChatMessages } from '@/components/chat-messages'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '@/components/ui/input-group'
import type { ChatSummary, ChatView, ClaudeSettings } from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/prompt')({
  validateSearch: (search): { chat?: number } =>
    Number.isInteger(search.chat) ? { chat: search.chat as number } : {},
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

type Run = { chatId: number; text: string; abort: AbortController }

function Prompt() {
  const site = siteRoute.useLoaderData()
  const { chats, chat, claude } = Route.useLoaderData()
  const { siteId } = Route.useParams()
  const router = useRouter()
  const navigate = useNavigate()
  const path = `/sites/${siteId}/chats`

  const [draft, setDraft] = useState('')
  const [run, setRun] = useState<Run | null>(null)
  const [error, setError] = useState<{ chatId?: number; text: string }>()

  const abort = run?.abort
  useEffect(() => () => abort?.abort(), [abort])

  const open = (chatId?: number) =>
    navigate({
      to: '/sites/$siteId/prompt',
      params: { siteId },
      search: { chat: chatId },
    })

  async function start(chatId: number, prompt: string) {
    const abort = new AbortController()
    let text = ''
    const show = () => setRun({ chatId, text, abort })
    show()
    setError(undefined)
    try {
      for await (const event of runChat(
        `${path}/${chatId}/run`,
        prompt,
        abort.signal,
      )) {
        if (event.type === 'delta') text += event.text
        else if (event.type === 'saved') {
          await router.invalidate()
          text = ''
        } else {
          setError({ chatId, text: event.message })
        }
        show()
      }
    } catch (cause) {
      if (!abort.signal.aborted) setError({ chatId, text: errorMessage(cause) })
    } finally {
      setRun(null)
      await router.invalidate()
    }
  }

  async function submit() {
    const text = draft.trim()
    if (!text || run) return
    setDraft('')
    if (chat) return start(chat.id, text)
    try {
      const { id } = await api<{ id: number }>('POST', path, { text })
      await open(id)
      await start(id, text)
    } catch (cause) {
      setDraft(text)
      setError({ text: errorMessage(cause) })
    }
  }

  async function act(action: () => Promise<unknown>) {
    try {
      await action()
    } catch (cause) {
      setError({ chatId: chat?.id, text: errorMessage(cause) })
    }
  }

  const running = run !== null && run.chatId === chat?.id

  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="min-w-0 truncate font-semibold">Prompt: {site.name}</h1>
        <div className="flex gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="outline" size="sm" />}
              disabled={chats.length === 0}
            >
              <HistoryIcon data-icon="inline-start" />
              Riwayat
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuGroup>
                {chats.map((item) => (
                  <DropdownMenuItem
                    key={item.id}
                    render={
                      <Link
                        to="/sites/$siteId/prompt"
                        params={{ siteId }}
                        search={{ chat: item.id }}
                      />
                    }
                  >
                    <span className="truncate">{item.title}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {chat && (
            <>
              <Button variant="outline" size="sm" onClick={() => open()}>
                <PlusIcon data-icon="inline-start" />
                Baru
              </Button>
              <ConfirmButton
                variant="ghost"
                size="icon-sm"
                aria-label="Hapus percakapan"
                disabled={running}
                title="Hapus percakapan ini?"
                description="Perubahan yang sudah dibuat di situs tetap ada."
                confirmLabel="Hapus"
                destructive
                onConfirm={() =>
                  act(async () => {
                    await api('DELETE', `${path}/${chat.id}`)
                    await open()
                  })
                }
              >
                <Trash2Icon />
              </ConfirmButton>
            </>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1">
        {chat ? (
          <ChatMessages
            key={chat.id}
            messages={chat.messages}
            liveText={running ? run.text : null}
          />
        ) : (
          <Empty className="h-full">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <MessageSquareIcon />
              </EmptyMedia>
              <EmptyTitle>Apa yang mau diubah?</EmptyTitle>
              <EmptyDescription>
                Misalnya “Buat halaman Kontak dengan Elementor, simpan sebagai
                draft”. Perubahan langsung dijalankan di situs, tanpa
                konfirmasi.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </div>

      {error && error.chatId === chat?.id && (
        <ErrorNote>{error.text}</ErrorNote>
      )}

      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <InputGroup>
          <InputGroupTextarea
            aria-label="Prompt"
            placeholder="Tulis perintah untuk situs ini"
            className="max-h-48"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault()
                submit()
              }
            }}
          />
          <InputGroupAddon align="block-end">
            <Link
              to="/"
              className="min-w-0 truncate text-xs underline underline-offset-4"
            >
              Model: {claude.model ?? claude.defaultModel}
            </Link>
            {run ? (
              <InputGroupButton
                variant="outline"
                size="sm"
                className="ml-auto"
                onClick={() => run.abort.abort()}
              >
                <SquareIcon data-icon="inline-start" />
                Hentikan
              </InputGroupButton>
            ) : (
              <InputGroupButton
                type="submit"
                variant="default"
                size="sm"
                className="ml-auto"
              >
                <ArrowUpIcon data-icon="inline-start" />
                Kirim
              </InputGroupButton>
            )}
          </InputGroupAddon>
        </InputGroup>
      </form>
    </div>
  )
}
