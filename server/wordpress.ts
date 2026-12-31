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
      'The Application Password of this site cannot be read because its encryption key is gone. Enter it again under Settings.',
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
      'The WP Manage Connector on this site is outdated. Download the latest version from the dashboard and install it again. If that does not help, another plugin hides the REST API.',
      'rest_no_route',
    )
  return new ConnectorMissingError(
    'This feature needs the WP Manage Connector plugin, which is not active on this site.',
    'rest_no_route',
  )
}

async function explainRejectedLogin(site: Credentials) {
  const info = await describeSite(site)
  if (info?.authentication && !('application-passwords' in info.authentication))
    return 'Application Passwords are turned off on this site, usually by a security plugin. In All-In-One Security, uncheck "Disable application password" under User Security, Additional settings.'
  return 'WordPress refused the login. Check the username and the Application Password.'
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
        'The site did not answer within 280 seconds. It may still be working on it; reload the status before you try again.',
      )
    throw new WordPressError(
      `Cannot reach ${site.url}. Check the address and the connection.`,
    )
  }
}

/** Reads an answer to its end. The connection can still break after it began. */
const readWhole = <T>(reading: Promise<T>) =>
  reading.catch(() => {
    throw new WordPressError(
      'The connection to the site broke before its answer was complete. It may still be working on it; reload the status before you try again.',
    )
  })

function parseJson(text: string) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

type ErrorBody = { code?: string; message?: string } | null

async function explainFailure(
  site: Credentials,
  route: string,
  { ok, status }: Response,
  data: ErrorBody,
) {
  if (ok)
    return new WordPressError(
      'The site answered with something this app cannot read. A plugin or theme may add a PHP warning to every answer. Look in the error log of the site, or turn WP_DEBUG_DISPLAY off in wp-config.php.',
    )
  if (data?.code === 'rest_no_route' && route.startsWith(CONNECTOR))
    return missingRouteError(site)
  if (status === 401)
    return new WordPressError(await explainRejectedLogin(site))
  if (status === 403)
    return new WordPressError(
      data?.message ??
        'The site blocks API access (403), usually through a security plugin. In All-In-One Security, open Firewall, find "WP REST API settings", then check "wp", "wp-manage" and "mcp" under "Whitelist REST routes".',
    )
  // WordPress describes a crash in HTML.
  const message = data?.message?.replace(/<[^>]+>/g, ' ').trim()
  return new WordPressError(
    message || `The site answered with error HTTP ${status}.`,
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
    const data: ErrorBody = parseJson(await readWhole(response.text()))
    throw await explainFailure(site, route, response, data)
  }
  const bytes = gunzipSync(Buffer.from(await readWhole(response.arrayBuffer())))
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
      `The site redirects to ${response.headers.get('location')}. Use that address as the site address.`,
    )
  const data: ErrorBody = parseJson(await readWhole(response.text()))
  if (response.ok && data) return data as T
  throw await explainFailure(site, route, response, data)
}
