import type {
  PluginReport,
  PluginStatus,
  SearchMetrics,
  SecurityReport,
  SeoReport,
  SiteStatus,
  TagArchives,
} from '../shared/types.ts'
import { connectorVersion, connectorZip } from './connector-zip.ts'
import {
  downloadPlugin,
  findGithubPlugin,
  findRelease,
} from './github-plugins.ts'
import { HttpError } from './http.ts'
import {
  CONNECTOR,
  ConnectorMissingError,
  type Credentials,
  request,
  WordPressError,
} from './wordpress.ts'

export const callConnector = <T>(
  site: Credentials,
  path: string,
  body?: Record<string, unknown>,
) => request<T>(site, CONNECTOR + path, body)

/** Returns null when the site has no connector, so updates are unavailable. */
export async function getStatus(
  site: Credentials,
  refresh = false,
): Promise<SiteStatus | null> {
  try {
    return await withOurUpdates(
      await callConnector(site, `status?refresh=${refresh ? 1 : 0}`),
      refresh,
    )
  } catch (error) {
    if (error instanceof ConnectorMissingError) return null
    throw error
  }
}

const isOlder = (version: string, than: string) =>
  version.localeCompare(than, 'en', { numeric: true }) < 0

/** wordpress.org does not know the connector, so this app announces its updates. */
function withConnectorUpdate(plugin: PluginStatus): PluginStatus {
  const latest = connectorVersion()
  return {
    ...plugin,
    newVersion: isOlder(plugin.version, latest) ? latest : null,
    // Older versions cannot replace themselves.
    canUpdate: !isOlder(plugin.version, '1.6.0'),
  }
}

/** Only the release counts: wordpress.org could have another plugin in the same folder. */
async function withGithubUpdate(
  plugin: PluginStatus,
  connector: string,
  refresh: boolean,
): Promise<PluginStatus> {
  const source = findGithubPlugin(plugin.file)
  if (!source) return plugin
  const found = await findRelease(source, refresh)
  const latest = 'release' in found ? found.release.version : plugin.version
  return {
    ...plugin,
    fromGithub: true,
    newVersion: isOlder(plugin.version, latest) ? latest : null,
    canUpdate: !isOlder(connector, '1.11.0'),
  }
}

async function withOurUpdates(
  status: SiteStatus,
  refresh: boolean,
): Promise<SiteStatus> {
  const connector = status.plugins.find(({ self }) => self)?.version ?? '0'
  const plugins = await Promise.all(
    status.plugins.map((plugin) =>
      plugin.self
        ? withConnectorUpdate(plugin)
        : withGithubUpdate(plugin, connector, refresh),
    ),
  )
  return { ...status, plugins }
}

/** Checks the address and login. The connector is optional. */
export async function checkConnection(site: Credentials) {
  if (await getStatus(site)) return
  await request(site, 'wp/v2/users/me')
}

export const upgradeDatabase = (site: Credentials) =>
  callConnector(site, 'upgrade-database', {})

export async function updateCore(site: Credentials) {
  const result = await callConnector<{ version: string }>(
    site,
    'update-core',
    {},
  )
  await upgradeDatabase(site)
  return result
}

export async function updatePlugin(site: Credentials, plugin: string) {
  if (plugin.endsWith('/wp-manage-connector.php'))
    return callConnector(site, 'update-connector', {
      version: connectorVersion(),
      package: Buffer.from(connectorZip()).toString('base64'),
    })
  if (findGithubPlugin(plugin)) return installFromGithub(site, plugin)
  return callConnector(site, 'update-plugin', { plugin })
}

/** Installs or updates it. This app downloads it, so the site never gets the GitHub token. */
export async function installFromGithub(site: Credentials, plugin: string) {
  const source = findGithubPlugin(plugin)
  if (!source) throw new HttpError(404, 'This plugin is not on GitHub.')
  const { version, bytes } = await downloadPlugin(source)
  return callConnector(site, 'install-package', {
    plugin,
    version,
    package: bytes.toString('base64'),
  })
}

export const updateTheme = (site: Credentials, theme: string) =>
  callConnector(site, 'update-theme', { theme })

export const setThemeAutoUpdate = (
  site: Credentials,
  theme: string,
  enabled: boolean,
) => callConnector(site, 'theme-auto-update', { theme, enabled })

export const setPluginActive = (
  site: Credentials,
  plugin: string,
  active: boolean,
) => callConnector(site, 'plugin-active', { plugin, active })

export const setPluginAutoUpdate = (
  site: Credentials,
  plugin: string,
  enabled: boolean,
) => callConnector(site, 'plugin-auto-update', { plugin, enabled })

export type SearchConsoleRow = SearchMetrics & { keys?: string[] | null }

export async function searchConsole(
  site: Credentials,
  query: {
    startDate: string
    endDate: string
    dimensions?: string[]
    limit?: number
  },
) {
  const { dimensions = [], limit = 100, ...range } = query
  const params = new URLSearchParams({
    ...range,
    dimensions: dimensions.join(),
    limit: String(limit),
  })
  const { rows } = await callConnector<{ rows: SearchConsoleRow[] }>(
    site,
    `search-console?${params}`,
  )
  return rows
}

/** Runs a report, or says what the site lacks for it. */
export async function reportOrMissing<T, M extends string>(
  report: Promise<T>,
  missingByCode: Record<string, M>,
): Promise<{ report: T } | { missing: M | 'connector' }> {
  try {
    return { report: await report }
  } catch (error) {
    const code = error instanceof WordPressError ? error.code : undefined
    if (code === 'rest_no_route') return { missing: 'connector' }
    if (code && Object.hasOwn(missingByCode, code))
      return { missing: missingByCode[code] }
    throw error
  }
}

/** Reads Rank Math. With `audit` it first runs its site audit again. */
export const getSeo = (
  site: Credentials,
  audit = false,
): Promise<PluginReport<SeoReport>> =>
  reportOrMissing(
    callConnector<SeoReport>(site, `seo?audit=${audit ? 1 : 0}`),
    { wpmc_no_rank_math: 'plugin' },
  )

// These refuse the Application Password, or every REST request made with it.
const BLOCKS_THIS_APP = new Set([
  'disable-application-password',
  'disallow-unauthorised-requests',
  'http-authentication-admin-frontend',
])

/** Reads All-In-One Security. */
export async function getSecurity(
  site: Credentials,
): Promise<PluginReport<SecurityReport>> {
  const result = await reportOrMissing(
    callConnector<SecurityReport>(site, 'security'),
    { wpmc_no_aios: 'plugin' as const },
  )
  if ('missing' in result) return result
  const inactive = result.report.inactive.map((item) => ({
    ...item,
    blocksThisApp: BLOCKS_THIS_APP.has(item.id),
  }))
  return { report: { ...result.report, inactive } }
}

export const unlockIp = (site: Credentials, ip: string) =>
  callConnector(site, 'unlock-ip', { ip })

/** Saves Rank Math fields of a post. An empty text restores the default. */
export async function saveSeo(
  site: Credentials,
  postId: number,
  fields: { title?: string; description?: string; focusKeyword?: string },
) {
  const meta = {
    rank_math_title: fields.title,
    rank_math_description: fields.description,
    rank_math_focus_keyword: fields.focusKeyword,
  }
  try {
    await request(site, 'rankmath/v1/updateMeta', {
      objectType: 'post',
      objectID: postId,
      meta,
    })
  } catch (error) {
    if (error instanceof WordPressError && error.code === 'rest_no_route')
      throw new WordPressError(
        'Rank Math is not active on this site, or its setup wizard is not finished.',
      )
    throw error
  }
}

export const getTagArchives = (site: Credentials) =>
  callConnector<TagArchives>(site, 'tag-archives')

export const setTagArchives = (site: Credentials, indexed: boolean) =>
  callConnector<TagArchives>(site, 'tag-archives', { indexed })
