import { callConnector } from './connector.ts'
import type { Site } from './schema.ts'
import { WordPressError } from './wordpress.ts'

type Restore = () => Promise<unknown>

/**
 * Lets the site keep the present version of a plugin. Returns how to put it back,
 * or null when the connector is too old for that.
 */
export async function prepareRollback(
  site: Site,
  plugin: string,
): Promise<Restore | null> {
  try {
    const { key } = await callConnector<{ key: string | null }>(
      site,
      'prepare-rollback',
      { plugin },
    )
    return key
      ? () => recover(site, key)
      : () => restorePreviousVersion(site, plugin)
  } catch (error) {
    if (error instanceof WordPressError && error.code === 'rest_no_route')
      return null
    throw error
  }
}

/** Needs a WordPress that still loads. */
export const restorePreviousVersion = (site: Site, plugin: string) =>
  callConnector(site, 'restore-plugin', { plugin })

/** Works even when the new version of the plugin stops WordPress from loading. */
async function recover(site: Site, key: string) {
  const response = await fetch(`${site.url}/?wpmc-recover=${Date.now()}`, {
    method: 'POST',
    body: new URLSearchParams({ wpmc_recovery_key: key }),
    redirect: 'manual',
    signal: AbortSignal.timeout(60_000),
  }).catch(() => null)
  const answer = (await response?.json().catch(() => null)) as {
    version?: string
    error?: string
  } | null
  if (!answer?.version)
    throw new WordPressError(answer?.error ?? 'The site does not answer.')
}
