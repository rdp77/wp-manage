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
  WrenchIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, errorMessage, runChat } from '@/api'
import { ConfirmButton, ErrorNote } from '@/components/page'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import { Button } from '@/components/ui/button'
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block'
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
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemTitle,
} from '@/components/ui/item'
import { Message, MessageContent } from '@/components/ui/message'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller'
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace'
import type {
  Approval,
  ChatPart,
  ChatSummary,
  ChatView,
} from '../../shared/types'

export const Route = createFileRoute('/sites/$siteId/prompt')({
  validateSearch: (search): { chat?: number } =>
    Number.isInteger(search.chat) ? { chat: search.chat as number } : {},
  loaderDeps: ({ search }) => ({ chat: search.chat }),
  loader: async ({ params, deps }) => {
    const path = `/sites/${params.siteId}/chats`
    const [chats, chat] = await Promise.all([
      api<ChatSummary[]>('GET', path),
      deps.chat ? api<ChatView>('GET', `${path}/${deps.chat}`) : null,
    ])
    return { chats, chat }
  },
  component: Prompt,
})
const siteRoute = getRouteApi('/sites/$siteId')

type Run = { chatId: number; text: string; abort: AbortController }

function Prompt() {
  const site = siteRoute.useLoaderData()
  const { chats, chat } = Route.useLoaderData()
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
  const waiting = running && chat.approval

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
          <MessageScrollerProvider
            key={chat.id}
            autoScroll
            defaultScrollPosition="end"
          >
            <MessageScroller>
              <MessageScrollerViewport>
                <MessageScrollerContent aria-busy={running} className="gap-5">
                  {chat.messages.map((message) => (
                    <MessageScrollerItem
                      key={message.id}
                      messageId={String(message.id)}
                      scrollAnchor={message.role === 'user'}
                    >
                      {message.role === 'user' ? (
                        <UserMessage parts={message.parts} />
                      ) : (
                        <AssistantMessage
                          parts={message.parts}
                          running={running}
                        />
                      )}
                    </MessageScrollerItem>
                  ))}
                  {running && !waiting && (
                    <MessageScrollerItem messageId="live">
                      {run.text ? (
                        <AssistantMessage
                          parts={[{ type: 'text', text: run.text }]}
                          running
                        />
                      ) : (
                        <p role="status" className="shimmer text-sm">
                          Claude sedang bekerja…
                        </p>
                      )}
                    </MessageScrollerItem>
                  )}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton aria-label="Ke pesan terakhir" />
            </MessageScroller>
          </MessageScrollerProvider>
        ) : (
          <Empty className="h-full">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <MessageSquareIcon />
              </EmptyMedia>
              <EmptyTitle>Apa yang mau diubah?</EmptyTitle>
              <EmptyDescription>
                Misalnya “Buat halaman Kontak dengan Elementor, simpan sebagai
                draft”. Setiap perubahan menunggu persetujuanmu dulu.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </div>

      {error && error.chatId === chat?.id && (
        <ErrorNote>{error.text}</ErrorNote>
      )}
      {waiting && (
        <ApprovalItem
          key={waiting.id}
          approval={waiting}
          onAnswer={(approve) =>
            act(() =>
              api('POST', `${path}/${chat.id}/approval`, {
                id: waiting.id,
                approve,
              }),
            )
          }
        />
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
            <span className="text-xs">Memakai Claude Code di komputer ini</span>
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

function UserMessage({ parts }: { parts: ChatPart[] }) {
  return (
    <Message align="end">
      <MessageContent>
        <span className="sr-only">Kamu:</span>
        <Bubble align="end" variant="muted">
          <BubbleContent className="whitespace-pre-wrap">
            {parts.map((part) => (part.type === 'text' ? part.text : ''))}
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  )
}

function AssistantMessage({
  parts,
  running,
}: {
  parts: ChatPart[]
  running: boolean
}) {
  return (
    <Message>
      <MessageContent>
        <span className="sr-only">Claude:</span>
        {parts.map((part, index) =>
          part.type === 'text' ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: parts keep their order
            <p key={index} className="whitespace-pre-wrap leading-relaxed">
              {part.text}
            </p>
          ) : (
            <Trace key={part.id}>
              <ToolRow part={part} running={running} />
            </Trace>
          ),
        )}
      </MessageContent>
    </Message>
  )
}

const json = (value: unknown) => JSON.stringify(value, null, 2)

function ToolRow({
  part: { name, input, result },
  running,
}: {
  part: Extract<ChatPart, { type: 'tool' }>
  running: boolean
}) {
  const active = !result && running
  const line = (
    <TraceLine
      status={active ? 'running' : result?.isError ? 'error' : undefined}
    >
      <TraceIcon>
        <WrenchIcon />
      </TraceIcon>
      <TraceTitle>{name}</TraceTitle>
      <TraceDescription>
        {active
          ? 'berjalan'
          : !result
            ? 'dihentikan'
            : result.isError
              ? 'tidak berhasil'
              : 'selesai'}
      </TraceDescription>
    </TraceLine>
  )
  if (!result) return line
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="flex flex-col gap-2">
        <CodeBlock size="sm">
          <CodeBlockContent wrap className="max-h-64">
            {json(input)}
          </CodeBlockContent>
        </CodeBlock>
        <CodeBlock
          size="sm"
          variant={result.isError ? 'destructive' : 'default'}
        >
          <CodeBlockContent wrap className="max-h-64">
            {result.text}
          </CodeBlockContent>
        </CodeBlock>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

function ApprovalItem({
  approval,
  onAnswer,
}: {
  approval: Approval
  onAnswer: (approve: boolean) => Promise<void>
}) {
  const [answered, setAnswered] = useState(false)
  const answer = (approve: boolean) => {
    setAnswered(true)
    onAnswer(approve).finally(() => setAnswered(false))
  }
  return (
    <Item variant="outline" role="group" aria-label="Persetujuan">
      <ItemContent>
        <ItemTitle role="status">Jalankan {approval.name}?</ItemTitle>
        <ItemDescription>
          Aksi ini mengubah situsmu. Periksa isinya dulu.
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button
          variant="outline"
          disabled={answered}
          onClick={() => answer(false)}
        >
          Tolak
        </Button>
        <Button disabled={answered} onClick={() => answer(true)}>
          Setujui
        </Button>
      </ItemActions>
      <ItemFooter>
        <CodeBlock size="sm">
          <CodeBlockContent wrap className="max-h-48">
            {json(approval.input)}
          </CodeBlockContent>
        </CodeBlock>
      </ItemFooter>
    </Item>
  )
}
