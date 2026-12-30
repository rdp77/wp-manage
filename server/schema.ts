import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { ChatPart } from '../shared/types.ts'

const createdAt = () =>
  integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date())

export const sites = sqliteTable('sites', {
  id: integer().primaryKey({ autoIncrement: true }),
  name: text().notNull(),
  url: text().notNull().unique(),
  username: text().notNull(),
  appPassword: text('app_password').notNull(),
  // The WordPress MCP Adapter server. Elementor adds its tools to it too.
  mcpUrl: text('mcp_url').notNull(),
  extraMcpUrl: text('extra_mcp_url'),
  createdAt: createdAt(),
})

export const chats = sqliteTable(
  'chats',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    siteId: integer('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    // The Claude Code session that holds the model's side of this chat.
    sessionId: text('session_id'),
    createdAt: createdAt(),
  },
  (t) => [index('chats_site_id_idx').on(t.siteId)],
)

export const messages = sqliteTable(
  'messages',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    chatId: integer('chat_id')
      .notNull()
      .references(() => chats.id, { onDelete: 'cascade' }),
    role: text({ enum: ['user', 'assistant'] }).notNull(),
    parts: text({ mode: 'json' }).$type<ChatPart[]>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('messages_chat_id_idx').on(t.chatId)],
)

export const settings = sqliteTable('settings', {
  key: text().primaryKey(),
  value: text().notNull(),
})

export type Site = typeof sites.$inferSelect
