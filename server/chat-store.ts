import { and, asc, eq, sql } from 'drizzle-orm'
import type { ChatMessage, ChatPart } from '../shared/types.ts'
import { db } from './db.ts'
import { messages } from './schema.ts'

const FIELDS = {
  id: messages.id,
  role: messages.role,
  parts: messages.parts,
}

export const history = (chatId: number): ChatMessage[] =>
  db
    .select(FIELDS)
    .from(messages)
    .where(eq(messages.chatId, chatId))
    .orderBy(asc(messages.id))
    .all()

export const save = (
  chatId: number,
  role: 'user' | 'assistant',
  parts: ChatPart[],
): ChatMessage =>
  db.insert(messages).values({ chatId, role, parts }).returning(FIELDS).get()

/** Adds the result to the message with this tool call, and returns that message. */
export function saveResult(
  chatId: number,
  toolId: string,
  result: { isError: boolean; text: string },
): ChatMessage | undefined {
  const message = db
    .select(FIELDS)
    .from(messages)
    .where(
      and(
        eq(messages.chatId, chatId),
        sql`instr(${messages.parts}, ${JSON.stringify(toolId)}) > 0`,
      ),
    )
    .orderBy(asc(messages.id))
    .get()
  if (!message) return
  const parts = message.parts.map((part) =>
    part.type === 'tool' && part.id === toolId ? { ...part, result } : part,
  )
  db.update(messages).set({ parts }).where(eq(messages.id, message.id)).run()
  return { ...message, parts }
}
