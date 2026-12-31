import type { PluginStatus, SiteStatus } from '../shared/types.ts'
import { getStatus } from './connector.ts'
import { findGithubPlugin } from './github-plugins.ts'
import { readReport } from './reports.ts'
import type { Site } from './schema.ts'
import { readSetting, writeSetting } from './settings.ts'
import { startUpdates } from './update-job.ts'

const RETRY_AFTER = 24 * 60 * 60 * 1000

/** WordPress updates the others itself. It does not know releases on GitHub. */
const isOurs = ({ autoUpdate, file }: PluginStatus) =>
  autoUpdate && findGithubPlugin(file) !== undefined

/** Installs new releases of the plugins from GitHub that the user set to automatic. */
export async function updateFromGithub(site: Site) {
  const stored = readReport<SiteStatus | null>(site, 'status')?.data
  if (!stored?.plugins.some(isOurs)) return
  const status = await getStatus(site)
  const updates = status?.plugins.filter(
    (plugin) => isOurs(plugin) && plugin.newVersion && plugin.canUpdate,
  )
  for (const { file, newVersion } of updates ?? []) {
    // The version, and when to try it again. Without a time: never.
    const key = `auto_update_tried:${site.url}:${file}`
    const [tried, retryAt = Infinity] = readSetting(key)?.split(' ') ?? []
    if (tried === newVersion && Date.now() < Number(retryAt)) continue
    const { job, finished } = startUpdates([site], { only: `plugin:${file}` })
    await finished
    const [item] = job.items
    // Waits a day, because every try could back up the whole site.
    const canRetry = item.state === 'failed' && !item.brokeSite
    writeSetting(
      key,
      canRetry ? `${newVersion} ${Date.now() + RETRY_AFTER}` : newVersion,
    )
  }
}
