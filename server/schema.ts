import {
  customType,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core'
import type { ChatPart } from '../shared/types.ts'
import { decrypt, encrypt } from './secrets.ts'

const createdAt = () =>
  integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date())

/** Text that is encrypted in the database. */
const secret = customType<{ data: string; driverData: string }>({
  dataType: () => 'text',
  toDriver: encrypt,
  fromDriver: decrypt,
})

export const sites = sqliteTable('sites', {
  id: integer().primaryKey({ autoIncrement: true }),
  name: text().notNull(),
  url: text().notNull().unique(),
  username: text().notNull(),
  appPassword: secret('app_password').notNull(),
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

/** The latest result of each check of a site. */
export const reports = sqliteTable(
  'reports',
  {
    siteId: integer('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    kind: text({
      enum: [
        'status',
        'search-console',
        'seo',
        'security',
        'index',
        'uptime',
        'merge-groups',
        'backup',
        'certificate',
        'vulnerabilities',
        'links',
        'speed',
      ],
    }).notNull(),
    // Null is a result too: the site has no connector.
    data: text({ mode: 'json' }).$type<unknown>(),
    checkedAt: integer('checked_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.kind] })],
)

/** How many pages Google had indexed on a day, for the chart. */
export const indexHistory = sqliteTable(
  'index_history',
  {
    siteId: integer('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    day: text().notNull(),
    indexed: integer().notNull(),
    total: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.day] })],
)

/** Everything that changed on a site through this app. */
export const activities = sqliteTable(
  'activities',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    siteId: integer('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    source: text({ enum: ['app', 'prompt', 'monitor'] }).notNull(),
    action: text().notNull(),
    detail: text(),
    error: text(),
    createdAt: createdAt(),
  },
  (t) => [index('activities_site_id_idx').on(t.siteId)],
)

export type Site = typeof sites.$inferSelect
