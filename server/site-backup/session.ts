import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { recordActivity } from '../activity.ts'
import { callConnector } from '../connector.ts'
import { db } from '../db.ts'
import { errorText } from '../error-text.ts'
import { findBrokenPage } from '../health.ts'
import { type Site, sites } from '../schema.ts'
import { decrypt, encrypt } from '../secrets.ts'
import { listSettings, writeSetting } from '../settings.ts'
import { isSiteBusy, withSiteLock } from '../site-lock.ts'
import { WordPressError } from '../wordpress.ts'
import {
  AGENT_GONE,
  type Agent,
  type AgentAccess,
  createAgent,
} from './agent.ts'

/** Long: the site may still be busy with the update when the app starts again. */
const RETRY_AFTER = 60_000

/** Followed by the id of the site. */
const SESSION = 'restore_session'
const sessionSchema = z.object({
  url: z.string(),
  key: z.string(),
  /** The restore worked, and only its leftovers remain. Undoing it would now lose files. */
  isDone: z.boolean().default(false),
  /**
   * Not a restore, but the old WordPress during an update of it. `kept`: it waits in case
   * the new one breaks the site. `returning`: it is being put back.
   */
  core: z.enum(['kept', 'returning']).optional(),
})
type Session = z.input<typeof sessionSchema>

export const sessionKey = (siteId: number) => `${SESSION}:${siteId}`

/** Kept until the site is clean, so the work can be ended when the app was closed. */
export const storeSession = (key: string, session: Session | null) =>
  writeSetting(key, session && encrypt(JSON.stringify(session)))

/** Lets the restored WordPress empty its caches. Returns whether the login still works. */
export const wake = (agent: Agent) =>
  agent.call<{ login: boolean }>('wake').then(
    ({ login }) => login,
    (error) => {
      console.warn('The site did not empty its caches:', error.message)
      return true
    },
  )

/** Deletes what the restore left on the site. */
export async function clean(agent: Agent, key: string) {
  await agent.finish('commit').catch((error) => {
    // An earlier try deleted the script, but its answer was lost.
    if (error.code !== AGENT_GONE) throw error
  })
  storeSession(key, null)
}

export async function undo(agent: Agent, key: string) {
  await agent.finish('rollback')
  await wake(agent)
  await clean(agent, key)
}

type Started = AgentAccess & {
  maxUpload: number
  freeSpace: number | false | null
  /** What the files take that the agent will copy. */
  keptBytes?: number
}

/** Puts the restore script on the site. `needed` is how many bytes it will write there. */
export async function startAgent(
  site: Site,
  route: string,
  body: Record<string, unknown>,
  needed: (started: Started) => number,
  core?: Session['core'],
) {
  const started = await callConnector<Started>(site, route, body)
  if (URL.parse(started.url)?.origin !== new URL(site.url).origin)
    throw new WordPressError(
      `The WordPress address (${started.url}) differs from the site address in this app.`,
    )
  const access = { url: started.url, key: started.key }
  const agent = createAgent(access)
  storeSession(sessionKey(site.id), { ...access, core })
  if (started.freeSpace && started.freeSpace < needed(started)) {
    await undo(agent, sessionKey(site.id))
    throw new WordPressError('The hosting has too little disk space for this.')
  }
  return { agent, access, maxUpload: started.maxUpload }
}

/** The sessions whose last try failed, so the history tells it once. */
const failed = new Set<string>()

/** Ends the restores and updates that this app could not finish. Call it again for what fails. */
export async function endInterruptedSessions() {
  // Together, so a site that does not answer holds up no other.
  await Promise.all(
    listSettings(SESSION).map(async ({ key, value }) => {
      const siteId = Number(key.split(':')[1])
      // Then the restore or update may still run, and needs its session.
      if (isSiteBusy(siteId)) return
      await withSiteLock(
        siteId,
        'The clean-up after an interrupted restore or update',
        () => endSession(key, value),
        'restore',
      )
    }),
  )
}

async function endSession(key: string, value: string) {
  const session = sessionSchema.safeParse(JSON.parse(decrypt(value) || 'null'))
  if (!session.success) return storeSession(key, null)
  const siteId = Number(key.split(':')[1])
  const site = db.select().from(sites).where(eq(sites.id, siteId)).get()
  const agent = createAgent(session.data)
  let action = 'Clean up after a restore'
  let error: string | undefined
  try {
    if (session.data.core)
      action = await endCoreUpdate(agent, key, session.data, site)
    else if (session.data.isDone) await clean(agent, key)
    else {
      action = 'Undo an interrupted restore'
      await undo(agent, key)
    }
  } catch (cause) {
    error = errorText(cause)
    if (failed.has(key)) return
    failed.add(key)
    console.error(`${action} of ${session.data.url} failed:`, cause)
  }
  if (!error) failed.delete(key)
  if (site) recordActivity(siteId, { source: 'monitor', action, error })
}

/** Puts the old WordPress back when the update that was cut off left the site broken. */
async function endCoreUpdate(
  agent: Agent,
  key: string,
  session: z.output<typeof sessionSchema>,
  site?: Site,
) {
  // Stops here when this computer is offline, which would make the site look broken.
  await agent.call('hash', { paths: '[]' })
  const isBroken =
    session.core === 'returning' ||
    (!session.isDone && site && (await findBrokenPage([site.url], RETRY_AFTER)))
  if (isBroken) await putCoreBack(agent, key, session)
  await clean(agent, key)
  return isBroken
    ? 'Put the old WordPress back after an interrupted update'
    : 'Clean up after an update of WordPress'
}

/** Ends with `isDone`, because the copies are in use then and only leftovers remain. */
export async function putCoreBack(agent: Agent, key: string, access: Session) {
  const { url, key: secret } = access
  storeSession(key, { url, key: secret, core: 'returning' })
  await agent.finish('swap')
  storeSession(key, { url, key: secret, isDone: true })
  await wake(agent)
}
