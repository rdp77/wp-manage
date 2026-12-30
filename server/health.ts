import { setTimeout as sleep } from 'node:timers/promises'
import type { Site } from './schema.ts'
import { request, WordPressError } from './wordpress.ts'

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
    return `Situs menjawab HTTP ${response.status}`
  } catch {
    return 'Situs tidak bisa dihubungi'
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

/** The first page that stays broken. WordPress is briefly closed during an update. */
export async function findBrokenPage(urls: string[], retryAfter: number) {
  for (const url of urls) {
    if (!(await findOutage(url))) continue
    await sleep(retryAfter)
    const problem = await findOutage(url)
    if (problem) return { url, problem }
  }
  return null
}
