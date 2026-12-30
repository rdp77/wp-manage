import type { SiteStatus } from '../shared/types.ts'
import type { Site } from './schema.ts'

export type Credentials = Pick<Site, 'url' | 'username' | 'appPassword'>

export class WordPressError extends Error {}

export const authorization = (site: Omit<Credentials, 'url'>) =>
  `Basic ${Buffer.from(`${site.username}:${site.appPassword}`).toString('base64')}`

async function request<T>(
  site: Credentials,
  path: string,
  body?: Record<string, unknown>,
): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${site.url}/wp-json/wp-manage/v1/${path}`, {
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

  if (data?.code === 'rest_no_route')
    throw new WordPressError(
      'Plugin WP Manage Connector belum aktif di situs ini, atau versinya lama.',
    )
  if (response.status === 401)
    throw new WordPressError(
      'WordPress menolak login. Cek username dan Application Password.',
    )
  if (response.status === 403)
    throw new WordPressError(
      data?.message ?? 'Akses ditolak. Akun ini harus Administrator.',
    )
  throw new WordPressError(
    data?.message ?? `Situs menjawab dengan error HTTP ${response.status}.`,
  )
}

export const getStatus = (site: Credentials, refresh = false) =>
  request<SiteStatus>(site, `status?refresh=${refresh ? 1 : 0}`)

export const upgradeDatabase = (site: Credentials) =>
  request(site, 'upgrade-database', {})

export async function updateCore(site: Credentials) {
  const result = await request<{ version: string }>(site, 'update-core', {})
  await upgradeDatabase(site)
  return result
}

export const updatePlugin = (site: Credentials, plugin: string) =>
  request(site, 'update-plugin', { plugin })

export const setPluginActive = (
  site: Credentials,
  plugin: string,
  active: boolean,
) => request(site, 'plugin-active', { plugin, active })

export const setPluginAutoUpdate = (
  site: Credentials,
  plugin: string,
  enabled: boolean,
) => request(site, 'plugin-auto-update', { plugin, enabled })
