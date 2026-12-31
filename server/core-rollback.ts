import type { Undo } from './checked-change.ts'
import { upgradeDatabase } from './connector.ts'
import { errorText } from './error-text.ts'
import type { Site } from './schema.ts'
import {
  clean,
  putCoreBack,
  sessionKey,
  startAgent,
  storeSession,
} from './site-backup/session.ts'
import { WordPressError } from './wordpress.ts'

/** Lets the site keep the present WordPress. Null when the connector is too old for that. */
export async function prepareCoreRollback(site: Site): Promise<Undo | null> {
  const key = sessionKey(site.id)
  try {
    const { agent, access } = await startAgent(
      site,
      'keep-core',
      {},
      ({ keptBytes = 0 }) => keptBytes,
      'kept',
    )
    await agent.finish('keep').catch(async (error) => {
      await clean(agent, key)
      throw error
    })
    let isHalfway = false
    return {
      run: async () => {
        isHalfway = true
        await putCoreBack(agent, key, access).catch((error) => {
          throw new WordPressError(
            `${errorText(error)} WP Manage tries it again every few minutes, so keep it running.`,
          )
        })
        isHalfway = false
        // The new version may have raised the number of the database. The old one would
        // then ask for an upgrade in wp-admin. A failure shows up in the check that follows.
        await upgradeDatabase(site).catch((error) =>
          console.warn(`No database upgrade of ${site.url}:`, error.message),
        )
      },
      result: 'The old WordPress is back',
      note: 'Nothing that was added to the site meanwhile was lost.',
      finish: async () => {
        // A later try goes on with the copies, so they must stay.
        if (isHalfway) return
        storeSession(key, { ...access, isDone: true })
        await clean(agent, key)
      },
    }
  } catch (error) {
    if (error instanceof WordPressError && error.code === 'rest_no_route')
      return null
    throw new WordPressError(
      `WordPress was not updated, because the present version could not be kept for when the new one breaks the site. ${errorText(error)}`,
    )
  }
}
