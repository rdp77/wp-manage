import { gunzipSync } from 'node:zlib'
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
export class ConnectorMissingError extends WordPressError {}

export function authorization({
  username,
  appPassword,
}: Omit<Credentials, 'url'>) {
  if (!appPassword)
    throw new WordPressError(
      'Application Password situs ini tidak bisa dibaca karena kunci enkripsinya hilang. Isi lagi di Pengaturan.',
    )
  return `Basic ${Buffer.from(`${username}:${appPassword}`).toString('base64')}`
}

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

export const CONNECTOR = 'wp-manage/v1/'

async function send(
  site: Credentials,
  route: string,
  body?: Record<string, unknown>,
) {
  const Authorization = authorization(site)
  const url = new URL(`${site.url}/wp-json/${route}`)
  // Keeps caches from answering with an older response.
  url.searchParams.set('_', String(Date.now()))
  try {
    return await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization,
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
}

type ErrorBody = { code?: string; message?: string } | null

async function explainFailure(
  site: Credentials,
  route: string,
  { status }: Response,
  data: ErrorBody,
) {
  if (data?.code === 'rest_no_route' && route.startsWith(CONNECTOR))
    return missingRouteError(site)
  if (status === 401)
    return new WordPressError(await explainRejectedLogin(site))
  if (status === 403)
    return new WordPressError(
      data?.message ??
        'Situs memblokir akses API (403), biasanya oleh plugin keamanan. Di All-In-One Security, buka Firewall, cari "WP REST API settings", lalu centang "wp", "wp-manage", dan "mcp" di "Whitelist REST routes".',
    )
  return new WordPressError(
    data?.message ?? `Situs menjawab dengan error HTTP ${status}.`,
    data?.code,
  )
}

/** Bytes from the connector, with what it says about them. */
export type Part<T> = { header: T; bytes: Buffer }

/** Calls a route of the connector that answers with bytes instead of JSON. */
export async function requestParts<T>(
  site: Credentials,
  path: string,
  body: Record<string, unknown>,
): Promise<Part<T>[]> {
  const route = CONNECTOR + path
  const response = await send(site, route, body)
  if (!response.ok || !response.headers.has('x-wpmc-bytes')) {
    const data = (await response.json().catch(() => null)) as ErrorBody
    throw await explainFailure(site, route, response, data)
  }
  const bytes = gunzipSync(Buffer.from(await response.arrayBuffer()))
  const parts: Part<T>[] = []
  for (let at = 0; at < bytes.length; ) {
    const start = at + 4 + bytes.readUInt32BE(at)
    const header = JSON.parse(bytes.toString('utf8', at + 4, start)) as T & {
      length?: number
    }
    at = header.length === undefined ? bytes.length : start + header.length
    parts.push({ header, bytes: bytes.subarray(start, at) })
  }
  return parts
}

/** Calls the REST API of the site. Every failure becomes a WordPressError. */
export async function request<T>(
  site: Credentials,
  route: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const response = await send(site, route, body)
  if (response.status >= 300 && response.status < 400)
    throw new WordPressError(
      `Situs mengalihkan ke ${response.headers.get('location')}. Pakai alamat itu sebagai alamat situs.`,
    )
  const data = (await response.json().catch(() => null)) as ErrorBody
  if (response.ok && data) return data as T
  throw await explainFailure(site, route, response, data)
}
