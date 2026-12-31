import { z } from 'zod'
import type { KumaMonitor, KumaView } from '../shared/types.ts'
import { errorText } from './checked-change.ts'
import { db } from './db.ts'
import { HttpError } from './http.ts'
import { type Site, sites } from './schema.ts'
import { decrypt, encrypt } from './secrets.ts'
import { readSetting, writeSetting } from './settings.ts'

const TIMEOUT = 10_000
/** Uptime Kuma answers 60 requests with an API key a minute, for all programs together. */
const REMEMBER = 30_000

/** The token alone, or the whole address that Uptime Kuma shows for a push monitor. */
const pushToken = z
  .string()
  .trim()
  .transform((text) => text.match(/\/api\/push\/([^/?#]+)/)?.[1] ?? text)
  .refine(
    (token) => /^[\w-]*$/.test(token),
    'Paste the push URL as Uptime Kuma shows it.',
  )

export const kumaInput = z.object({
  /** Empty turns the connection off. */
  url: z.union([
    z.literal(''),
    z
      .url({
        protocol: /^https?$/,
        error:
          'The address of Uptime Kuma must start with https:// or http://.',
      })
      .transform((url) => {
        const { origin, pathname } = new URL(url)
        return origin + pathname.replace(/\/(dashboard.*)?$/, '')
      }),
  ]),
  apiKey: z.string().trim(),
  /** Tell Uptime Kuma every minute that this app runs. */
  push: z.boolean(),
  pushToken,
})
type Stored = z.output<typeof kumaInput>

const KEY = 'uptime_kuma'

/** With the secrets, so only for the server. */
function readKuma(): Stored | null {
  const stored = readSetting(KEY)
  const text = stored && decrypt(stored)
  return text ? kumaInput.parse(JSON.parse(text)) : null
}

async function ask(url: string, headers: Record<string, string> = {}) {
  const response = await fetch(url, {
    headers,
    // A redirect could take the key or the token to another server.
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT),
  }).catch(() => {
    throw new Error('Uptime Kuma does not answer. Check its address.')
  })
  if (response.status >= 300 && response.status < 400)
    throw new Error(
      `Uptime Kuma redirects to ${response.headers.get('location')}. Use that address.`,
    )
  return response
}

async function readMonitors({ url, apiKey }: Stored) {
  const response = await ask(`${url}/metrics`, {
    Authorization: `Basic ${Buffer.from(`:${apiKey}`).toString('base64')}`,
  })
  if (response.status === 401)
    throw new Error(
      'Uptime Kuma refused the API key. Make a new one there under Settings, API Keys, and enter it on the main dashboard.',
    )
  const text = await response.text()
  // The page of Uptime Kuma itself, or another program at this address.
  if (!response.ok || !text.includes('# HELP'))
    throw new Error(
      `There are no Uptime Kuma metrics at this address (HTTP ${response.status}).`,
    )
  return parseMetrics(text)
}

const STATUS = ['down', 'up', 'pending', 'maintenance'] as const

type Found = KumaMonitor & { url: string; hostname: string }

/** Reads the text format of Prometheus, as far as Uptime Kuma uses it. */
export function parseMetrics(text: string): Found[] {
  const monitors = new Map<string, Found>()
  for (const [, metric, list, number] of text.matchAll(
    /^monitor_(status|response_time|uptime_ratio)\{(.*)\} (\S+)/gm,
  )) {
    const labels = readLabels(list)
    // Older versions have no monitor_id.
    const id =
      labels.monitor_id ?? JSON.stringify({ ...labels, window: undefined })
    const monitor = monitors.get(id) ?? {
      id,
      name: labels.monitor_name,
      status: 'pending',
      responseMs: null,
      uptimeDay: null,
      uptimeMonth: null,
      url: labels.monitor_url,
      hostname: labels.monitor_hostname,
    }
    monitors.set(id, monitor)
    const value = Number(number)
    if (metric === 'status') monitor.status = STATUS[value] ?? 'pending'
    // -1 means that there was no answer to time.
    else if (metric === 'response_time')
      monitor.responseMs = value >= 0 ? value : null
    else if (labels.window === '1d') monitor.uptimeDay = value
    else if (labels.window === '30d') monitor.uptimeMonth = value
  }
  return [...monitors.values()]
}

const readLabels = (list: string): Record<string, string> =>
  Object.fromEntries(
    [...list.matchAll(/(\w+)="((?:\\.|[^"\\])*)"/g)].map(([, name, value]) => [
      name,
      value.replace(/\\(.)/g, (_, char) => (char === 'n' ? '\n' : char)),
    ]),
  )

const withoutWww = (host: string) => host.replace(/^www\./, '')

/** How much of the address of a site a monitor shares, or -1 when it watches another one. */
function matchLength(site: Site, monitor: Found) {
  const { host, hostname, pathname } = new URL(site.url)
  const folder = pathname.replace(/\/$/, '')
  const watched = URL.parse(monitor.url)
  if (watched?.host) {
    const isSame =
      withoutWww(watched.host) === withoutWww(host) &&
      `${watched.pathname}/`.startsWith(`${folder}/`)
    return isSame ? folder.length : -1
  }
  // A ping or a port has no address of a page.
  const isSame = withoutWww(monitor.hostname) === withoutWww(hostname)
  return isSame && !folder ? 0 : -1
}

/** The monitors by site id. One of "a.com/blog" belongs to that site, and not to "a.com". */
export function groupBySite(all: Site[], monitors: Found[]) {
  const groups: KumaView['sites'] = {}
  for (const monitor of monitors) {
    const [best] = all
      .map((site) => ({ id: site.id, length: matchLength(site, monitor) }))
      .filter(({ length }) => length >= 0)
      .toSorted((a, b) => b.length - a.length)
    if (!best) continue
    const { url: _, hostname: __, ...shown } = monitor
    groups[best.id] ??= []
    groups[best.id].push(shown)
  }
  return groups
}

let remembered: { at: number; monitors: Found[]; error: string | null } | null =
  null
let pushError: string | null = null

async function getMonitors(kuma: Stored) {
  if (remembered && Date.now() - remembered.at < REMEMBER) return remembered
  const result = await readMonitors(kuma).then(
    (monitors) => ({ monitors, error: null }),
    (error) => ({ monitors: [], error: errorText(error) }),
  )
  remembered = { at: Date.now(), ...result }
  return remembered
}

/** For the pages, so without the key and the token. */
export async function viewKuma(): Promise<KumaView> {
  const kuma = readKuma()
  if (!kuma)
    return {
      url: null,
      hasKey: false,
      push: false,
      pushError: null,
      error: null,
      sites: {},
    }
  const { monitors, error } = await getMonitors(kuma)
  return {
    url: kuma.url,
    hasKey: kuma.apiKey !== '',
    push: kuma.push,
    pushError: kuma.push ? pushError : null,
    error,
    sites: groupBySite(db.select().from(sites).all(), monitors),
  }
}

async function push({ url, pushToken }: Stored) {
  const response = await ask(`${url}/api/push/${pushToken}?status=up&msg=OK`)
  const answer = (await response.json().catch(() => null)) as {
    ok?: boolean
    msg?: string
  } | null
  if (!answer?.ok)
    throw new Error(
      `Uptime Kuma refused the sign of life: ${answer?.msg ?? `HTTP ${response.status}`}`,
    )
}

/** Lets Uptime Kuma warn the user when this app or computer is off. */
export async function pushHeartbeat() {
  const kuma = readKuma()
  if (!kuma?.push) return
  try {
    await push(kuma)
    pushError = null
  } catch (error) {
    // Once, not every minute.
    if (!pushError) console.warn(errorText(error))
    pushError = errorText(error)
  }
}

/** Saves the connection only when it works. */
export async function saveKuma(input: Stored) {
  if (!input.url) {
    writeSetting(KEY, null)
    remembered = null
    return
  }
  const before = readKuma()
  // Never sends a stored secret to another server.
  const known =
    before && new URL(before.url).origin === new URL(input.url).origin
      ? before
      : null
  const kuma = {
    ...input,
    apiKey: input.apiKey || (known?.apiKey ?? ''),
    pushToken: input.pushToken || (known?.pushToken ?? ''),
  }
  if (kuma.push && !kuma.pushToken)
    throw new HttpError(400, 'Enter the push URL of a push monitor.')
  try {
    const monitors = await readMonitors(kuma)
    if (kuma.push) await push(kuma)
    remembered = { at: Date.now(), monitors, error: null }
  } catch (error) {
    throw new HttpError(400, errorText(error))
  }
  pushError = null
  writeSetting(KEY, encrypt(JSON.stringify(kuma)))
}
