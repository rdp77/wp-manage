import type { Undo } from './checked-change.ts'
import { callConnector, setPluginActive } from './connector.ts'
import type { Site } from './schema.ts'
import { WordPressError } from './wordpress.ts'

/** A plugin by its main file, or a theme by its folder. */
export type Extension = { plugin: string } | { theme: string }

/** Asks the connector to prepare for a failure. Undefined when it is too old for that. */
async function prepare(site: Site, route: string, extension: Extension) {
  try {
    const { key } = await callConnector<{ key: string | null }>(
      site,
      route,
      extension,
    )
    return key
  } catch (error) {
    if (error instanceof WordPressError && error.code === 'rest_no_route')
      return
    throw error
  }
}

/** Lets the site keep the present version of a plugin or theme. */
export async function prepareRollback(
  site: Site,
  extension: Extension,
): Promise<Undo | null> {
  const key = await prepare(site, 'prepare-rollback', extension)
  if (key === undefined) return null
  return {
    run: () =>
      key ? recover(site, key) : restorePreviousVersion(site, extension),
    result: 'The old version is back',
    note: `Automatic updates of this ${'theme' in extension ? 'theme' : 'plugin'} are now off.`,
  }
}

/** Lets the site turn a plugin off again, even when it stops WordPress from loading. */
export async function prepareActivation(
  site: Site,
  plugin: string,
): Promise<Undo> {
  const key = await prepare(site, 'prepare-activation', { plugin })
  return {
    run: () =>
      key ? recover(site, key) : setPluginActive(site, plugin, false),
    result: 'The plugin is off again',
  }
}

/** Needs a WordPress that still loads. */
export const restorePreviousVersion = (site: Site, extension: Extension) =>
  callConnector(site, 'restore-plugin', extension)

/** Works even when a plugin or theme stops WordPress from loading. */
async function recover(site: Site, key: string) {
  const response = await fetch(`${site.url}/?wpmc-recover=${Date.now()}`, {
    method: 'POST',
    body: new URLSearchParams({ wpmc_recovery_key: key }),
    redirect: 'manual',
    signal: AbortSignal.timeout(60_000),
  }).catch(() => null)
  const answer = (await response?.json().catch(() => null)) as {
    version?: string
    deactivated?: boolean
    error?: string
  } | null
  if (!answer?.version && !answer?.deactivated)
    throw new WordPressError(answer?.error ?? 'The site does not answer.')
}
