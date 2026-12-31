import { WrenchIcon } from 'lucide-react'
import { memo } from 'react'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block'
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
import type { ChatPart, ChatView } from '../../shared/types'

type ToolPart = Extract<ChatPart, { type: 'tool' }>

/** `liveText` is the reply that is still being written, or null when idle. */
export function ChatMessages({
  messages,
  liveText,
}: {
  messages: ChatView['messages']
  liveText: string | null
}) {
  const running = liveText !== null
  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition="end">
      <MessageScroller>
        <MessageScrollerViewport>
          <MessageScrollerContent aria-busy={running} className="gap-5">
            {messages.map(({ id, role, parts }) => (
              <MessageScrollerItem
                key={id}
                messageId={String(id)}
                scrollAnchor={role === 'user'}
              >
                {role === 'user' ? (
                  <UserMessage parts={parts} />
                ) : (
                  <AssistantMessage parts={parts} running={running} />
                )}
              </MessageScrollerItem>
            ))}
            {running && (
              <MessageScrollerItem messageId="live">
                {liveText ? (
                  <AssistantMessage
                    parts={[{ type: 'text', text: liveText }]}
                    running
                  />
                ) : (
                  <p role="status" className="shimmer text-sm">
                    Claude is working…
                  </p>
                )}
              </MessageScrollerItem>
            )}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton aria-label="To the last message" />
      </MessageScroller>
    </MessageScrollerProvider>
  )
}

// Remembered: the page renders again for every word Claude writes.
const UserMessage = memo(function UserMessage({
  parts,
}: {
  parts: ChatPart[]
}) {
  return (
    <Message align="end">
      <MessageContent>
        <span className="sr-only">You:</span>
        <Bubble align="end" variant="muted">
          <BubbleContent className="whitespace-pre-wrap">
            {parts.map((part) => (part.type === 'text' ? part.text : ''))}
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  )
})

const AssistantMessage = memo(function AssistantMessage({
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
})

const json = (value: unknown) => JSON.stringify(value, null, 2)

const TOOL_STATES = {
  running: { status: 'running', label: 'running' },
  stopped: { status: undefined, label: 'stopped' },
  failed: { status: 'error', label: 'failed' },
  done: { status: undefined, label: 'done' },
} as const

function toolState({ result }: ToolPart, running: boolean) {
  if (!result) return running ? 'running' : 'stopped'
  return result.isError ? 'failed' : 'done'
}

function ToolRow({ part, running }: { part: ToolPart; running: boolean }) {
  const { name, input, result } = part
  const { status, label } = TOOL_STATES[toolState(part, running)]
  const line = (
    <TraceLine status={status}>
      <TraceIcon>
        <WrenchIcon />
      </TraceIcon>
      <TraceTitle>{name}</TraceTitle>
      <TraceDescription>{label}</TraceDescription>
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
