import { and, desc, eq } from 'drizzle-orm'
import { type Context, Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import {
  followChat,
  forgetSession,
  isChatRunning,
  startChat,
  stopChat,
  viewChat,
} from './chat.ts'
import { db } from './db.ts'
import { body, findSite, HttpError } from './http.ts'
import { chats } from './schema.ts'

/** The conversations with Claude about one site, below /api/sites/:siteId. */
export const chatRoutes = new Hono()

function findChat(c: Context) {
  const site = findSite(c)
  const chat = db
    .select()
    .from(chats)
    .where(
      and(
        eq(chats.id, Number(c.req.param('chatId'))),
        eq(chats.siteId, site.id),
      ),
    )
    .get()
  if (!chat) throw new HttpError(404, 'Conversation not found.')
  return { site, chat }
}

export function assertChatsIdle(owned: { id: number }[]) {
  if (owned.some(({ id }) => isChatRunning(id)))
    throw new HttpError(409, 'Claude is still working. Stop the prompt first.')
}

chatRoutes.get('/chats', (c) =>
  c.json(
    db
      .select({ id: chats.id, title: chats.title })
      .from(chats)
      .where(eq(chats.siteId, findSite(c).id))
      .orderBy(desc(chats.id))
      .all(),
  ),
)

const promptText = z.string().trim().min(1, 'Write a prompt first.').max(50_000)

chatRoutes.post('/chats', async (c) => {
  const site = findSite(c)
  const { text } = await body(c, z.object({ text: promptText }))
  const title = text.split('\n', 1)[0].slice(0, 80)
  const chat = db
    .insert(chats)
    .values({ siteId: site.id, title })
    .returning()
    .get()
  return c.json({ id: chat.id }, 201)
})

chatRoutes.get('/chats/:chatId', (c) => c.json(viewChat(findChat(c).chat)))

chatRoutes.delete('/chats/:chatId', async (c) => {
  const { chat } = findChat(c)
  assertChatsIdle([chat])
  await forgetSession(chat)
  db.delete(chats).where(eq(chats.id, chat.id)).run()
  return c.json({})
})

chatRoutes.post('/chats/:chatId/run', async (c) => {
  const { site, chat } = findChat(c)
  const { text } = await body(c, z.object({ text: promptText }))
  startChat(chat, site, text)
  return c.json({}, 202)
})

chatRoutes.get('/chats/:chatId/events', (c) => {
  const { chat } = findChat(c)
  return streamSSE(c, async (stream) => {
    const left = new AbortController()
    stream.onAbort(() => left.abort())
    await followChat(
      chat.id,
      (event) => stream.writeSSE({ data: JSON.stringify(event) }),
      left.signal,
    )
  })
})

chatRoutes.post('/chats/:chatId/stop', (c) => {
  stopChat(findChat(c).chat.id)
  return c.json({})
})
