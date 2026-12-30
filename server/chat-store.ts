import { asc, eq } from 'drizzle-orm'
import type { ChatPart } from '../shared/types.ts'
import { db } from './db.ts'
import { messages } from './schema.ts'

export const history = (chatId: number) =>
  db
    .select()
    .from(messages)
    .where(eq(messages.chatId, chatId))
    .orderBy(asc(messages.id))
    .all()

export const save = (
  chatId: number,
  role: 'user' | 'assistant',
  parts: ChatPart[],
) => db.insert(messages).values({ chatId, role, parts }).run()

export function saveResult(
  chatId: number,
  toolId: string,
  result: { isError: boolean; text: string },
) {
  for (const { id, parts } of history(chatId)) {
    if (!parts.some((part) => part.type === 'tool' && part.id === toolId))
      continue
    db.update(messages)
      .set({
        parts: parts.map((part) =>
          part.type === 'tool' && part.id === toolId
            ? { ...part, result }
            : part,
        ),
      })
      .where(eq(messages.id, id))
      .run()
  }
}
