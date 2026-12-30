import type {
  PluginReport,
  SearchMetrics,
  SecurityReport,
  SeoReport,
  SiteStatus,
} from '../shared/types.ts'
import type { Site } from './schema.ts'

export type Credentials = Pick<Site, 'url' | 'username' | 'appPassword'>

export class WordPressError extends Error {
  /** The error code of WordPress, if it sent one. */
  readonly code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

/** The site works, but the plugin that runs updates is not active there. */
class ConnectorMissingError extends WordPressError {}

export const authorization = (site: Omit<Credentials, 'url'>) =>
  `Basic ${Buffer.from(`${site.username}:${site.appPassword}`).toString('base64')}`

/** What the REST API of the site says about itself, to explain a failure. */
async function describeSite(site: Credentials) {
  try {
    const response = await fetch(
      `${site.url}/wp-json/?_fields=home,namespaces,authentication&_=${Date.now()}`,
      {
        headers: { Authorization: authorization(site) },
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000),
      },
    )
    if (!response.ok) return null
    return (await response.json()) as {
      home?: string
      namespaces?: string[]
      authentication?: object
    }
  } catch {
    return null
  }
}

async function missingRouteError(site: Credentials) {
  const info = await describeSite(site)
  if (info?.namespaces?.includes('wp-manage/v1'))
    return new WordPressError(
      'WP Manage Connector di situs ini versi lama. Unduh versi terbaru dari dashboard, lalu pasang ulang. Kalau tetap gagal, ada plugin lain yang menyembunyikan REST API.',
      'rest_no_route',
    )
  return new ConnectorMissingError(
    'Fitur ini butuh plugin WP Manage Connector, yang belum aktif di situs ini.',
    'rest_no_route',
  )
}

async function explainRejectedLogin(site: Credentials) {
  const info = await describeSite(site)
  if (info?.authentication && !('application-passwords' in info.authentication))
    return 'Application Password dimatikan di situs ini, biasanya oleh plugin keamanan. Di All-In-One Security, hapus centang "Disable application password" di User Security, Additional settings.'
  return 'WordPress menolak login. Cek username dan Application Password.'
}

const CONNECTOR = 'wp-manage/v1/'

async function request<T>(
  site: Credentials,
  route: string,
  body?: Record<string, unknown>,
): Promise<T> {
  let response: Response
  try {
    const url = new URL(`${site.url}/wp-json/${route}`)
    // Keeps caches from answering with an older response.
    url.searchParams.set('_', String(Date.now()))
    response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: authorization(site),
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
      // A redirect would drop the credentials or turn a POST into a GET.
      redirect: 'manual',
      signal: AbortSignal.timeout(280_000),
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError')
      throw new WordPressError(
        'Situs tidak menjawab dalam 280 detik. Prosesnya mungkin masih berjalan di sana; muat ulang status sebelum mencoba lagi.',
      )
    throw new WordPressError(
      `Tidak bisa menghubungi ${site.url}. Cek alamat dan koneksinya.`,
    )
  }

  if (response.status >= 300 && response.status < 400)
    throw new WordPressError(
      `Situs mengalihkan ke ${response.headers.get('location')}. Pakai alamat itu sebagai alamat situs.`,
    )

  const data = (await response.json().catch(() => null)) as {
    code?: string
    message?: string
  } | null
  if (response.ok && data) return data as T

  if (data?.code === 'rest_no_route' && route.startsWith(CONNECTOR))
    throw await missingRouteError(site)
  if (response.status === 401)
    throw new WordPressError(await explainRejectedLogin(site))
  if (response.status === 403)
    throw new WordPressError(
      data?.message ??
        'Situs memblokir akses API (403), biasanya oleh plugin keamanan. Di All-In-One Security, buka Firewall, cari "WP REST API settings", lalu centang "wp", "wp-manage", dan "mcp" di "Whitelist REST routes".',
    )
  throw new WordPressError(
    data?.message ?? `Situs menjawab dengan error HTTP ${response.status}.`,
    data?.code,
  )
}

const callConnector = <T>(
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
    return await callConnector(site, `status?refresh=${refresh ? 1 : 0}`)
  } catch (error) {
    if (error instanceof ConnectorMissingError) return null
    throw error
  }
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

export const updatePlugin = (site: Credentials, plugin: string) =>
  callConnector(site, 'update-plugin', { plugin })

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

async function pluginReport<T>(
  request: Promise<T>,
  inactiveCode: string,
): Promise<PluginReport<T>> {
  try {
    return { report: await request }
  } catch (error) {
    const code = error instanceof WordPressError ? error.code : undefined
    if (code === inactiveCode) return { missing: 'plugin' }
    if (code === 'rest_no_route') return { missing: 'connector' }
    throw error
  }
}

/** Reads Rank Math. With `audit` it first runs its site audit again. */
export const getSeo = (site: Credentials, audit = false) =>
  pluginReport(
    callConnector<SeoReport>(site, `seo?audit=${audit ? 1 : 0}`),
    'wpmc_no_rank_math',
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
  const result = await pluginReport(
    callConnector<SecurityReport>(site, 'security'),
    'wpmc_no_aios',
  )
  if ('report' in result)
    for (const item of result.report.inactive)
      item.blocksThisApp = BLOCKS_THIS_APP.has(item.id)
  return result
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
