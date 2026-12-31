import { z } from 'zod'
import type {
  PluginReport,
  ShortsmithReport,
  TurnauCalendar,
  TurnauReport,
} from '../shared/types.ts'
import { callConnector, reportOrMissing } from './connector.ts'
import type { Credentials } from './wordpress.ts'

// Turnau writes articles from keywords, Shortsmith from YouTube Shorts.

const limit = z.number().int().min(1).max(100).default(20)

export const turnauQuery = z.object({
  status: z
    .enum(['idea', 'queued', 'processing', 'done', 'failed', 'duplicate'])
    .optional(),
  limit,
})

export const turnauKeywordsInput = z.object({
  keywords: z
    .string()
    .trim()
    .min(1, 'Enter at least one keyword.')
    .max(20_000)
    .describe(
      'One keyword per line. Add what the article should cover after a "|".',
    ),
  queue: z
    .boolean()
    .default(false)
    .describe('Put them in the writing queue instead of saving them as ideas.'),
})

export const turnauWriteInput = z.object({
  id: z.number().int().positive().describe('The id of the keyword.'),
})

export const turnauIdeasInput = z.object({
  topic: z
    .string()
    .trim()
    .max(200)
    .default('')
    .describe('Leave empty for ideas based on the website.'),
  count: z.number().int().min(5).max(50).default(15),
})

export const turnauCalendarQuery = z.object({
  month: z
    .string()
    .regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Use a month such as 2027-01.')
    .optional()
    .describe('Such as 2027-01. The default is this month.'),
})

export const shortsmithQuery = z.object({
  status: z
    .enum([
      'pending',
      'processing',
      'needs_transcript',
      'published',
      'scheduled',
      'drafted',
      'dryrun',
      'failed',
      'duplicate',
      'skipped',
    ])
    .optional(),
  limit,
})

export const shortsmithJobInput = z.object({
  kind: z
    .enum(['run', 'fetch'])
    .describe(
      '"run" writes articles, "fetch" only looks for new videos on YouTube.',
    ),
  videoId: z
    .string()
    .optional()
    .describe('Only for "run": this video, instead of the next ones waiting.'),
})

const toQuery = ({ status = '', limit }: { status?: string; limit: number }) =>
  new URLSearchParams({ status, limit: String(limit) })

export const getTurnau = (
  site: Credentials,
  query: z.input<typeof turnauQuery> = {},
): Promise<PluginReport<TurnauReport>> =>
  reportOrMissing(
    callConnector<TurnauReport>(
      site,
      `turnau?${toQuery(turnauQuery.parse(query))}`,
    ),
    { wpmc_no_turnau: 'plugin' },
  )

export const addTurnauKeywords = (
  site: Credentials,
  input: z.output<typeof turnauKeywordsInput>,
) =>
  callConnector<{ added: number; skipped: number }>(
    site,
    'turnau/keywords',
    input,
  )

export const writeTurnau = (
  site: Credentials,
  input: z.output<typeof turnauWriteInput>,
) => callConnector<{ started: number }>(site, 'turnau/write', input)

export const suggestTurnauKeywords = (
  site: Credentials,
  input: z.output<typeof turnauIdeasInput>,
) => callConnector<{ started: boolean }>(site, 'turnau/ideas', input)

export const retryTurnau = (site: Credentials) =>
  callConnector<{ queued: number }>(site, 'turnau/retry', {})

export const getTurnauCalendar = (
  site: Credentials,
  { month = '' }: z.output<typeof turnauCalendarQuery>,
): Promise<PluginReport<TurnauCalendar>> =>
  reportOrMissing(
    callConnector<TurnauCalendar>(site, `turnau/calendar?month=${month}`),
    { wpmc_no_turnau: 'plugin' },
  )

export const getShortsmith = (
  site: Credentials,
  query: z.input<typeof shortsmithQuery> = {},
): Promise<PluginReport<ShortsmithReport>> =>
  reportOrMissing(
    callConnector<ShortsmithReport>(
      site,
      `shortsmith?${toQuery(shortsmithQuery.parse(query))}`,
    ),
    { wpmc_no_shortsmith: 'plugin' },
  )

export const addShortsmithJob = (
  site: Credentials,
  input: z.output<typeof shortsmithJobInput>,
) => callConnector<{ added: boolean }>(site, 'shortsmith/jobs', input)
