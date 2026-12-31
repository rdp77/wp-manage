import type { PluginStatus, SiteStatus } from '../shared/types.ts'
import { getStatus } from './connector.ts'
import { findGithubPlugin } from './github-plugins.ts'
import { readReport } from './reports.ts'
import type { Site } from './schema.ts'
import { readSetting, writeSetting } from './settings.ts'
import { startUpdates, whenUpdated } from './update-job.ts'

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
    // An update that failed is not repeated by itself, because every try could back up the whole site.
    const key = `auto_update_tried:${site.url}:${file}`
    if (readSetting(key) === newVersion) continue
    startUpdates([site], { only: `plugin:${file}` })
    await whenUpdated()
    writeSetting(key, newVersion)
  }
}
