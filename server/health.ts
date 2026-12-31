import { setTimeout as sleep } from 'node:timers/promises'
import type { Site } from './schema.ts'
import { request, WordPressError } from './wordpress.ts'

const UNREACHABLE = 'Site cannot be reached'
/** How long a check waits for this computer to be online again. */
const OFFLINE_LIMIT = 10 * 60 * 1000

/** Whether this computer has a connection, so a site that does not answer is to blame itself. */
export const isOnline = () =>
  fetch('https://www.gstatic.com/generate_204', {
    signal: AbortSignal.timeout(10_000),
  }).then(
    () => true,
    () => false,
  )

/** Why visitors cannot open an address, or null. */
export async function findOutage(address: string) {
  const url = new URL(address)
  // Gets past page caches, which hide a broken WordPress.
  url.searchParams.set('wp-manage-check', String(Date.now()))
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) })
    await response.body?.cancel()
    // A login or a firewall answers 401 or 403, so the server itself works.
    if (response.ok || [401, 403].includes(response.status)) return null
    return `Site answers HTTP ${response.status}`
  } catch {
    return UNREACHABLE
  }
}

/** A few pages that differ in template, so plugins that break only one show up. */
async function findSamplePages(site: Site) {
  const links = async (route: string) => {
    try {
      const items = await request<{ link: string }[]>(site, route)
      return items.map(({ link }) => link)
    } catch (error) {
      if (error instanceof WordPressError) return []
      throw error
    }
  }
  const found = await Promise.all([
    links('wp/v2/pages?per_page=2&_fields=link'),
    links('wp/v2/posts?per_page=1&_fields=link'),
  ])
  const { origin } = new URL(site.url)
  return found.flat().filter((link) => URL.parse(link)?.origin === origin)
}

/** The home page and a few others, without those that are broken already. */
export async function findWorkingPages(site: Site) {
  const urls = [...new Set([site.url, ...(await findSamplePages(site))])]
  const outages = await Promise.all(urls.map(findOutage))
  return urls.filter((_, index) => !outages[index])
}

/** Looks again after a pause, and waits while this computer is offline. */
async function findLastingOutage(url: string, retryAfter: number) {
  // Does not count the time that this computer sleeps.
  const giveUpAt = performance.now() + OFFLINE_LIMIT
  while (performance.now() < giveUpAt) {
    await sleep(retryAfter)
    const problem = await findOutage(url)
    if (problem !== UNREACHABLE) return problem
    // Asks once more, because the connection may have come back just now.
    if (await isOnline()) return findOutage(url)
  }
  throw new WordPressError(
    'This computer is offline, so the site could not be checked. Look at the site when you are online again.',
  )
}

/** The first page that stays broken. WordPress is briefly closed during an update. */
export async function findBrokenPage(urls: string[], retryAfter: number) {
  for (const url of urls) {
    if (!(await findOutage(url))) continue
    const problem = await findLastingOutage(url, retryAfter)
    if (problem) return { url, problem }
  }
  return null
}
