import { z } from 'zod'
import * as connector from './connector.ts'
import * as contentPlugins from './content-plugins.ts'
import {
  databaseItemsQuery,
  getDatabase,
  getDatabaseItems,
} from './database-cleaner.ts'
import { indexCheck } from './index-status.ts'
import type { SiteTool } from './mcp.ts'
import type { Site } from './schema.ts'
import { coreUpdate, extensionUpdate, updateNow } from './updates.ts'

const date = z.iso.date()

function tool<T extends z.ZodObject>(
  name: string,
  description: string,
  input: T,
  run: (input: z.output<T>) => Promise<unknown>,
  annotations?: { readOnlyHint: boolean },
): [string, SiteTool] {
  const inputSchema = z.toJSONSchema(input, {
    io: 'input',
  }) as SiteTool['definition']['inputSchema']
  return [
    name,
    {
      definition: { name, description, inputSchema, annotations },
      call: async (args) => ({
        content: [
          {
            type: 'text',
            text: JSON.stringify(await run(input.parse(args))),
          },
        ],
      }),
    },
  ]
}

/** A tool that changes nothing, so it stays out of the history. */
const readTool = <T extends z.ZodObject>(
  name: string,
  description: string,
  input: T,
  run: (input: z.output<T>) => Promise<unknown>,
) => tool(name, description, input, run, { readOnlyHint: true })

/** Tools this app adds to those of the site. Most need the connector. */
export const appTools = (site: Site): [string, SiteTool][] => [
  readTool(
    'wp-manage-check-updates',
    'Lists the WordPress version, the installed plugins and themes, and the updates available for them. newVersion is null when there is no update. canUpdate is false when a plugin needs a licence first, or, with fromGithub, a newer connector.',
    z.object({
      refresh: z
        .boolean()
        .default(false)
        .describe('Ask wordpress.org again instead of using cached results.'),
    }),
    async ({ refresh }) => {
      const status = await connector.getStatus(site, refresh)
      return (
        status ?? 'The WP Manage Connector plugin is not active on this site.'
      )
    },
  ),
  tool(
    'wp-manage-update-wordpress',
    'Updates WordPress itself to the newest version, including its database, and checks that the site still works.',
    z.object({}),
    () => updateNow(site, coreUpdate(site)),
  ),
  tool(
    'wp-manage-update-plugin',
    'Updates one plugin to its newest version, and checks that the site still works. If not, it puts the old version back.',
    z.object({
      plugin: z
        .string()
        .min(1)
        .describe('The "file" of the plugin, from wp-manage-check-updates.'),
    }),
    ({ plugin }) => updateNow(site, extensionUpdate(site, { plugin })),
  ),
  tool(
    'wp-manage-update-theme',
    'Updates one theme to its newest version, and checks that the site still works. If not, it puts the old version back. Changes the owner made in the files of the theme itself are lost.',
    z.object({
      theme: z
        .string()
        .min(1)
        .describe('The "slug" of the theme, from wp-manage-check-updates.'),
    }),
    ({ theme }) => updateNow(site, extensionUpdate(site, { theme })),
  ),
  readTool(
    'wp-manage-search-console',
    'Reads Google Search Console: clicks, impressions, ctr (0 to 1) and average position in Google Search. Rows are grouped by the dimensions; without dimensions there is one total. Numbers of the last three days are incomplete. This is search traffic, not all visitors.',
    z.object({
      startDate: date,
      endDate: date,
      dimensions: z
        .array(z.enum(['date', 'query', 'page', 'country', 'device']))
        .optional(),
      limit: z.number().int().min(1).max(1000).default(100),
    }),
    (query) => connector.searchConsole(site, query),
  ),
  readTool(
    'wp-manage-index-status',
    'Reads the last check of which pages Google has indexed, and its reason for the others. null means it never ran: the user starts it on the dashboard of the site.',
    z.object({}),
    async () => indexCheck.report(site)?.data ?? null,
  ),
  tool(
    'wp-manage-save-seo',
    'Saves the Rank Math SEO title, meta description or focus keyword of one post or page. Only the given fields change, and they are live at once. An empty text restores the default. Rank Math recalculates the SEO score only when the post is opened and saved in its editor.',
    z.object({
      postId: z.number().int().positive(),
      title: z
        .string()
        .optional()
        .describe('About 60 characters. May use Rank Math variables.'),
      description: z.string().optional().describe('About 155 characters.'),
      focusKeyword: z
        .string()
        .optional()
        .describe('Separate several with commas. The first is the main one.'),
    }),
    async ({ postId, ...fields }) => {
      await connector.saveSeo(site, postId, fields)
      return { saved: fields }
    },
  ),
  readTool(
    'wp-manage-security-status',
    'Reads All-In-One Security: its score, the protections that are off, the locked IP addresses, and the failed logins of the last week. Never recommend a protection with blocksThisApp: it would lock this app out of the site.',
    z.object({}),
    () => connector.getSecurity(site),
  ),
  tool(
    'wp-manage-unlock-ip',
    'Unlocks an IP address that All-In-One Security locked out after failed logins.',
    z.object({ ip: z.string().describe('One of the locked addresses.') }),
    ({ ip }) => connector.unlockIp(site, ip),
  ),
  readTool(
    'wp-manage-turnau-status',
    'Reads Turnau, the plugin that writes SEO articles from a keyword list: what it does now, its limits, the number of keywords per status, and the newest keywords with their articles. "problem" says why it cannot write. "mode" says whether new articles become drafts, get scheduled, or go live at once.',
    contentPlugins.turnauQuery,
    (query) => contentPlugins.getTurnau(site, query),
  ),
  tool(
    'wp-manage-turnau-add-keywords',
    'Adds keywords to Turnau. Keywords that are too similar to existing ones are skipped. Queued keywords are written automatically only when "automatic" is on.',
    contentPlugins.turnauKeywordsInput,
    (input) => contentPlugins.addTurnauKeywords(site, input),
  ),
  tool(
    'wp-manage-turnau-write',
    'Starts writing one Turnau article in the background. It costs AI tokens, and the article may go live at once, depending on "mode". It takes minutes: this returns before it is done, so do not wait for it.',
    contentPlugins.turnauWriteInput,
    (input) => contentPlugins.writeTurnau(site, input),
  ),
  tool(
    'wp-manage-turnau-suggest',
    'Lets the AI of Turnau suggest keywords in the background. It costs AI tokens and can take minutes. Nothing is added to the list: the result appears as "ideas" in wp-manage-turnau-status.',
    contentPlugins.turnauIdeasInput,
    (input) => contentPlugins.suggestTurnauKeywords(site, input),
  ),
  tool(
    'wp-manage-turnau-retry-failed',
    'Puts every failed Turnau keyword back in the queue. When "automatic" is on, they are written by themselves, which costs AI tokens for each one. Read why they failed first.',
    z.object({}),
    () => contentPlugins.retryTurnau(site),
  ),
  readTool(
    'wp-manage-turnau-calendar',
    'Reads which posts went live or are scheduled on each day of a month, and the publishing times that are still free for Turnau. Times are in the time zone of the site.',
    contentPlugins.turnauCalendarQuery,
    (query) => contentPlugins.getTurnauCalendar(site, query),
  ),
  tool(
    'wp-manage-turnau-change-keywords',
    'Puts Turnau keywords in the writing queue, takes them out of it, or deletes them from the list.',
    contentPlugins.turnauBulkInput,
    (input) => contentPlugins.changeTurnauKeywords(site, input),
  ),
  readTool(
    'wp-manage-turnau-refresh-status',
    'Lists published Turnau articles that lost clicks or rank just below the top in Google ("candidates"), and those with a new text that waits for a decision ("waiting"). "task" is the last work in the background. Needs Turnau 0.6.0 with Search Console connected in its settings.',
    z.object({}),
    () => contentPlugins.getTurnauRefresh(site),
  ),
  tool(
    'wp-manage-turnau-refresh-prepare',
    'Lets the AI of Turnau improve one published article in the background. It costs AI tokens and takes minutes, so do not wait for it. Nothing goes live: the user reviews the new text on the Turnau page of this app, and decides there.',
    contentPlugins.postIdInput,
    (input) => contentPlugins.prepareTurnauRefresh(site, input),
  ),
  readTool(
    'wp-manage-turnau-refresh-text',
    'Compares the new text of a Turnau article that waits for a decision with the present one, line by line.',
    contentPlugins.refreshTextQuery,
    (query) => contentPlugins.getTurnauRefreshText(site, query),
  ),
  readTool(
    'wp-manage-shortsmith-status',
    'Reads Shortsmith, the plugin that writes articles from YouTube Shorts: what it does now, waiting jobs, the number of videos per status, and the newest videos with their articles. "problem" says why it cannot write. Videos with status "skipped" are no Shorts. "editedLanguages" are articles the owner changed by hand. "google" has the search numbers of the last 28 days.',
    contentPlugins.shortsmithQuery,
    (query) => contentPlugins.getShortsmith(site, query),
  ),
  tool(
    'wp-manage-shortsmith-run',
    'Adds a background job to Shortsmith. "run" costs AI tokens and its articles may go live at once. It takes minutes: this returns before it is done, so do not wait for it. "added" is false when the same job was waiting already. "refresh" with a video replaces its text, also what the owner changed by hand: ask first when "editedLanguages" is not empty.',
    contentPlugins.shortsmithJobInput,
    (input) => contentPlugins.addShortsmithJob(site, input),
  ),
  tool(
    'wp-manage-shortsmith-change-video',
    'Publishes, schedules or takes offline the articles of one Shortsmith video, corrects whether it is a Short, fetches its transcript, dismisses a changed title, or fixes the Polylang language of its articles.',
    contentPlugins.shortsmithVideoInput,
    (input) => contentPlugins.changeShortsmithVideo(site, input),
  ),
  readTool(
    'wp-manage-database-status',
    'Reads Advanced Database Cleaner: how much of each kind can be cleaned up, and the cleanup schedules. You cannot clean from here: the user does that on the "Database" page.',
    z.object({}),
    () => getDatabase(site),
  ),
  readTool(
    'wp-manage-database-items',
    'Lists tables, options, meta data, cron jobs or other data in the database with their sizes, but not their values. isProtected is true for what belongs to WordPress itself. Searching needs the premium version of the plugin.',
    databaseItemsQuery,
    (query) => getDatabaseItems(site, query),
  ),
]
