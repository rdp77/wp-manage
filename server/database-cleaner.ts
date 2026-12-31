import { z } from 'zod'
import type {
  DatabaseItems,
  DatabaseJob,
  DatabaseReport,
  PluginReport,
} from '../shared/types.ts'
import { recordActivity } from './activity.ts'
import { errorText } from './checked-change.ts'
import { callConnector, reportOrMissing } from './connector.ts'
import type { Site } from './schema.ts'
import { backUpDatabase } from './site-backup/before-update.ts'
import { lockSites } from './site-lock.ts'
import type { Credentials } from './wordpress.ts'

// Advanced Database Cleaner finds and deletes what a site does not need.

const ACTIONS = {
  optimize: 'Optimize',
  repair: 'Repair',
  empty: 'Empty',
  delete: 'Delete',
  'autoload-on': 'Turn on autoload of',
  'autoload-off': 'Turn off autoload of',
}
type Action = keyof typeof ACTIONS

/** These lose no data, so they need no backup. */
const HARMLESS = new Set<Action>([
  'optimize',
  'repair',
  'autoload-on',
  'autoload-off',
])
const HARMLESS_KINDS = new Set(['tables_to_optimize', 'tables_to_repair'])

const kind = z.string().regex(/^[a-z_]+$/, 'Unknown kind of data.')

export const databaseItemsQuery = z.object({
  kind: kind.describe(
    'tables, options, transients, posts_meta, users_meta, post_types, cron_jobs, or a "kind" of the general cleanup.',
  ),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).default(''),
  filter: z
    .enum([
      '',
      'expired',
      'duplicated',
      'unused',
      'no-action',
      'to-optimize',
      'to-repair',
      'autoload',
    ])
    .default(''),
  sort: z.enum(['', 'size', 'name']).default(''),
})

export const databasePurgeInput = z.object({ kinds: z.array(kind).min(1) })

export const databaseActionInput = z.object({
  kind,
  action: z.enum(Object.keys(ACTIONS) as [Action, ...Action[]]),
  items: z.array(z.record(z.string(), z.unknown())).min(1).max(100),
})

export const databaseTaskInput = z.object({
  id: z.string().default(''),
  name: z.string().trim().min(1, 'Enter a name.').max(200),
  frequency: z.string().min(1),
  start: z.number().int().positive(),
  active: z.boolean(),
  kinds: z.array(kind).min(1, 'Choose what to clean.'),
})

export const databaseTaskIdInput = z.object({ id: z.string().min(1) })

export const getDatabase = (
  site: Credentials,
): Promise<PluginReport<DatabaseReport>> =>
  reportOrMissing(callConnector<DatabaseReport>(site, 'database-cleaner'), {
    wpmc_no_database_cleaner: 'plugin',
  })

export const getDatabaseItems = (
  site: Credentials,
  query: z.output<typeof databaseItemsQuery>,
) =>
  callConnector<DatabaseItems>(
    site,
    `database-cleaner/items?${new URLSearchParams(
      Object.entries(query).map(([name, value]) => [name, String(value)]),
    )}`,
  )

const jobs = new Map<number, DatabaseJob>()

export const getDatabaseJob = (site: Site) => jobs.get(site.id) ?? null

type Work = {
  title: string
  /** For the history. */
  detail: string
  needsBackup: boolean
  /** Returns what was done. */
  run: (step: (name: string) => void) => Promise<string>
}

/** Runs in the background, because the backup before it can take minutes. */
function start(site: Site, { title, detail, needsBackup, run }: Work) {
  const release = lockSites([site.id], 'A cleanup of the database')
  const job: DatabaseJob = {
    title,
    step: 'Preparing',
    finishedAt: null,
    result: null,
    error: null,
  }
  jobs.set(site.id, job)

  async function work() {
    try {
      if (needsBackup) {
        job.step = 'Making a backup of the database'
        await backUpDatabase(site)
      }
      job.step = 'Working'
      job.result = await run((name) => {
        job.step = name
      })
    } catch (error) {
      job.error = errorText(error)
    } finally {
      job.finishedAt = new Date().toISOString()
      release()
    }
    recordActivity(site.id, {
      source: 'app',
      action: title,
      detail: [detail, job.result].filter(Boolean).join(' '),
      error: job.error ?? undefined,
    })
  }
  work()
  return job
}

const readable = (name: string) => name.replaceAll('_', ' ')

/** Deletes everything of these kinds, except what the plugin is set to leave. */
export const purgeDatabase = (
  site: Site,
  { kinds }: z.output<typeof databasePurgeInput>,
) =>
  start(site, {
    title: 'Clean up database',
    detail: `${kinds.map(readable).join(', ')}.`,
    needsBackup: kinds.some((name) => !HARMLESS_KINDS.has(name)),
    run: async (step) => {
      let total = 0
      for (const name of kinds) {
        step(`Cleaning ${readable(name)}`)
        const { deleted } = await callConnector<{ deleted: number }>(
          site,
          'database-cleaner/purge',
          { kind: name },
        ).catch((error) => {
          throw new Error(
            `${total} cleaned up, then ${readable(name)} failed: ${errorText(error)}`,
          )
        })
        total += deleted
      }
      return `${total} cleaned up.`
    },
  })

const nameOf = ({ name, id }: Record<string, unknown>) =>
  String(name ?? `ID ${id}`)

export const changeDatabaseItems = (
  site: Site,
  input: z.output<typeof databaseActionInput>,
) =>
  start(site, {
    title: `${ACTIONS[input.action]} ${readable(input.kind)}`,
    detail: `${input.items.map(nameOf).join(', ')}.`,
    needsBackup: !HARMLESS.has(input.action),
    run: async () => {
      const result = await callConnector<{ done: number; protected: number }>(
        site,
        'database-cleaner/action',
        input,
      )
      const failed = input.items.length - result.done - result.protected
      return [
        `${result.done} done.`,
        result.protected &&
          `${result.protected} left alone, because they belong to WordPress itself.`,
        failed > 0 && `${failed} did not change.`,
      ]
        .filter(Boolean)
        .join(' ')
    },
  })
