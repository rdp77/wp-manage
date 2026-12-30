import { z } from 'zod'
import type { SiteTool } from './mcp.ts'
import type { Site } from './schema.ts'
import * as wordpress from './wordpress.ts'

const date = z.iso.date()

function tool<T extends z.ZodObject>(
  name: string,
  description: string,
  input: T,
  run: (input: z.output<T>) => Promise<unknown>,
): [string, SiteTool] {
  const inputSchema = z.toJSONSchema(input, {
    io: 'input',
  }) as SiteTool['definition']['inputSchema']
  return [
    name,
    {
      definition: { name, description, inputSchema },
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

/** Tools this app adds to those of the site. Most need the connector. */
export const appTools = (site: Site): [string, SiteTool][] => [
  tool(
    'wp-manage-check-updates',
    'Lists the WordPress version, the installed plugins, and the updates available for them. newVersion is null when there is no update. canUpdate is false when a plugin needs a licence first.',
    z.object({
      refresh: z
        .boolean()
        .default(false)
        .describe('Ask wordpress.org again instead of using cached results.'),
    }),
    async ({ refresh }) => {
      const status = await wordpress.getStatus(site, refresh)
      return (
        status ?? 'The WP Manage Connector plugin is not active on this site.'
      )
    },
  ),
  tool(
    'wp-manage-update-wordpress',
    'Updates WordPress itself to the newest version, including its database. Makes no backup.',
    z.object({}),
    () => wordpress.updateCore(site),
  ),
  tool(
    'wp-manage-update-plugin',
    'Updates one plugin to its newest version. Makes no backup.',
    z.object({
      plugin: z
        .string()
        .min(1)
        .describe('The "file" of the plugin, from wp-manage-check-updates.'),
    }),
    ({ plugin }) => wordpress.updatePlugin(site, plugin),
  ),
  tool(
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
    (query) => wordpress.searchConsole(site, query),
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
      await wordpress.saveSeo(site, postId, fields)
      return { saved: fields }
    },
  ),
  tool(
    'wp-manage-security-status',
    'Reads All-In-One Security: its score, the protections that are off, the locked IP addresses, and the failed logins of the last week. Never recommend a protection with blocksThisApp: it would lock this app out of the site.',
    z.object({}),
    () => wordpress.getSecurity(site),
  ),
  tool(
    'wp-manage-unlock-ip',
    'Unlocks an IP address that All-In-One Security locked out after failed logins.',
    z.object({ ip: z.string().describe('One of the locked addresses.') }),
    ({ ip }) => wordpress.unlockIp(site, ip),
  ),
]
