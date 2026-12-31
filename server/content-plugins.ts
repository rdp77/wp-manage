import { z } from 'zod'
import type {
  PluginLog,
  PluginReport,
  ShortsmithReport,
  ShortsmithVideoDetails,
  TurnauCalendar,
  TurnauRefresh,
  TurnauRefreshText,
  TurnauReport,
} from '../shared/types.ts'
import { callConnector, reportOrMissing } from './connector.ts'
import type { Credentials } from './wordpress.ts'

// Turnau writes articles from keywords, Shortsmith from YouTube Shorts.

const limit = z.coerce.number().int().min(1).max(100).default(20)
const page = z.coerce.number().int().min(1).default(1)
const search = z
  .string()
  .trim()
  .max(200)
  .default('')
  .describe('Part of the keyword or title.')

export const logQuery = z.object({
  level: z.enum(['', 'info', 'warning', 'error']).default(''),
  page,
})

export const turnauQuery = z.object({
  status: z
    .enum(['idea', 'queued', 'processing', 'done', 'failed', 'duplicate'])
    .optional(),
  search,
  page,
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
  recipe: z
    .string()
    .default('')
    .describe('The id of a recipe. Empty uses the default one.'),
})

export const turnauWriteInput = z.object({
  id: z.number().int().positive().describe('The id of the keyword.'),
  forced: z
    .boolean()
    .default(false)
    .describe('Write it although a similar article exists.'),
})

export const turnauBulkInput = z.object({
  action: z
    .enum(['queue', 'unqueue', 'delete'])
    .describe('"delete" removes keywords from the list. Their articles stay.'),
  ids: z.array(z.number().int().positive()).min(1).max(100),
})

export const turnauRecipeInput = z.object({
  id: z.string().default(''),
  name: z.string().trim().min(1, 'Enter a name.').max(200),
  instructions: z.string().trim().min(1, 'Enter instructions.').max(20_000),
})

export const recipeIdInput = z.object({ id: z.string().min(1) })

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

export const postIdInput = z.object({
  id: z.number().int().positive().describe('The id of the article.'),
})

export const refreshTextQuery = z.object({
  id: z.coerce.number().int().positive().describe('The id of the article.'),
})

export const refreshDecisionInput = postIdInput.extend({
  time: z
    .number()
    .int()
    .positive()
    .describe('The "time" of the text that was reviewed.'),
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
  search,
  page,
  limit,
})

export const shortsmithJobInput = z.object({
  kind: z
    .enum(['run', 'fetch', 'complete', 'refresh'])
    .describe(
      '"run" writes articles, "fetch" only looks for new videos on YouTube, "complete" writes the languages that articles lack, "refresh" writes old AI articles again with the newest prompt.',
    ),
  videoId: z
    .string()
    .optional()
    .describe(
      'Not for "fetch". Without it, "run" takes the next videos that wait, and the others take every video.',
    ),
  withoutAi: z
    .boolean()
    .optional()
    .describe('Only for "run" with a video: use the transcript as the text.'),
  test: z
    .boolean()
    .optional()
    .describe('Only for "run": keep a preview, without making an article.'),
  mode: z
    .enum(['saved', 'anyway'])
    .optional()
    .describe(
      'Only for "run" with a video. "saved" makes the article from its test result, without new AI tokens. "anyway" is for a duplicate: it writes the article although a similar one exists.',
    ),
})

export const shortsmithVideoInput = z.object({
  videoId: z.string().min(1),
  action: z
    .enum([
      'publish',
      'schedule',
      'draft',
      'mark-short',
      'mark-no-short',
      'fetch-transcript',
      'fix-language',
      'dismiss-change',
    ])
    .describe(
      '"publish" and "schedule" are for draft articles. "draft" takes articles offline. "mark-no-short" also takes them offline and skips the video. "dismiss-change" forgets that the title on YouTube changed.',
    ),
})

export const videoQuery = z.object({ videoId: z.string().min(1) })

export const transcriptInput = z.object({
  videoId: z.string().min(1),
  transcript: z.string().trim().max(200_000),
})

export const jobIdInput = z.object({ id: z.number().int().positive() })

const toQuery = (input: Record<string, string | number | undefined>) =>
  new URLSearchParams(
    Object.entries(input).map(([name, value]) => [name, String(value ?? '')]),
  )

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

export const changeTurnauKeywords = (
  site: Credentials,
  input: z.output<typeof turnauBulkInput>,
) => callConnector<{ changed: number }>(site, 'turnau/bulk', input)

export const readLog = (
  site: Credentials,
  plugin: 'turnau' | 'shortsmith',
  query: z.output<typeof logQuery>,
) => callConnector<PluginLog>(site, `${plugin}/log?${toQuery(query)}`)

export const changeShortsmithVideo = (
  site: Credentials,
  input: z.output<typeof shortsmithVideoInput>,
) => callConnector<{ message: string }>(site, 'shortsmith/video', input)

export const getShortsmithVideo = (
  site: Credentials,
  query: z.output<typeof videoQuery>,
) =>
  callConnector<ShortsmithVideoDetails>(
    site,
    `shortsmith/video?${toQuery(query)}`,
  )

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

export const getTurnauRefresh = (
  site: Credentials,
): Promise<PluginReport<TurnauRefresh>> =>
  reportOrMissing(callConnector<TurnauRefresh>(site, 'turnau/refresh'), {
    wpmc_no_turnau: 'plugin',
  })

export const getTurnauRefreshText = (
  site: Credentials,
  { id }: z.output<typeof refreshTextQuery>,
) => callConnector<TurnauRefreshText>(site, `turnau/refresh-text?id=${id}`)

export const prepareTurnauRefresh = (
  site: Credentials,
  input: z.output<typeof postIdInput>,
) => callConnector<{ started: boolean }>(site, 'turnau/refresh-prepare', input)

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
