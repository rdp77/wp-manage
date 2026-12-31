import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import type { BrokenLink, LinkReport } from '../shared/types.ts'
import { isOnline } from './health.ts'
import type { Site } from './schema.ts'
import { createSiteCheck } from './site-check.ts'
import { request, WordPressError } from './wordpress.ts'

/** Enough for most sites, and polite to small hosting. */
const MAX_PAGES = 1000
const PARALLEL = 4
const MAX_REDIRECTS = 10
const TIMEOUT = 20_000
/** Some sites refuse programs that do not look like a browser. */
const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
}

export const linkCheck = createSiteCheck<LinkReport>(
  'links',
  async (site, check) => {
    const { urls, isPartial } = await listPages(site)
    check.total = urls.length
    const places = new Map<string, Set<string>>()
    const problems = new Map<string, string>()
    await inParallel(urls, async (page) => {
      const { problem, links } = await readPage(page)
      if (problem) problems.set(page, problem)
      for (const link of links) {
        const pages = places.get(link) ?? new Set()
        places.set(link, pages.add(page))
      }
      check.checked++
    })

    // Then the site or this computer is offline, which says nothing about the links.
    if (problems.size === urls.length)
      throw new Error(
        `No page of this site could be read: ${[...problems.values()][0]}.`,
      )

    const checked = new Set(urls)
    const links = [...places.keys()].filter((link) => !checked.has(link))
    check.total += links.length
    await inParallel(links, async (link) => {
      const problem = await findLinkProblem(link, site)
      if (problem) problems.set(link, problem)
      check.checked++
    })
    const broken = [...problems].map(
      ([url, problem]): BrokenLink => ({
        url,
        problem,
        pages: [...(places.get(url) ?? [])],
      }),
    )
    return {
      report: { pages: urls.length, links: places.size, broken, isPartial },
    }
  },
)

async function inParallel<T>(items: T[], run: (item: T) => Promise<unknown>) {
  const waiting = items.values()
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (const item of waiting) await run(item)
    }),
  )
}

/** WordPress has no empty page after the last one, but this error. */
const isAfterLastPage = (error: unknown) =>
  error instanceof WordPressError &&
  error.code === 'rest_post_invalid_page_number'

/** The home page and all published posts and pages. */
async function listPages(site: Site) {
  const urls = new Set([withoutHash(new URL(site.url))])
  const { origin } = new URL(site.url)
  for (const type of ['pages', 'posts'])
    for (let page = 1; urls.size <= MAX_PAGES; page++) {
      const items = await request<{ link: string }[]>(
        site,
        `wp/v2/${type}?per_page=100&page=${page}&_fields=link`,
      ).catch((error) => {
        if (isAfterLastPage(error)) return []
        throw error
      })
      for (const { link } of items) {
        const url = URL.parse(link)
        if (url?.origin === origin) urls.add(withoutHash(url))
      }
      if (items.length < 100) break
    }
  const all = [...urls]
  return { urls: all.slice(0, MAX_PAGES), isPartial: all.length > MAX_PAGES }
}

function withoutHash(url: URL) {
  url.hash = ''
  return url.href
}

/** Without a connection, every link would look broken. */
async function assertOnline() {
  if (!(await isOnline()))
    throw new Error(
      'This computer went offline during the check. Start it again when you are online.',
    )
}

async function readPage(url: string) {
  try {
    const response = await fetch(url, {
      headers: HEADERS,
      signal: AbortSignal.timeout(TIMEOUT),
    })
    const isHtml = response.headers.get('content-type')?.includes('text/html')
    const html = isHtml ? await response.text() : ''
    if (!isHtml) await response.body?.cancel()
    return response.ok
      ? { problem: null, links: findLinks(html, response.url) }
      : { problem: `Answers HTTP ${response.status}`, links: [] }
  } catch {
    await assertOnline()
    return { problem: 'Does not answer', links: [] }
  }
}

/** Addresses that do something, or only work after a login. */
const SKIP =
  /\/wp-(admin|login\.php)|\/xmlrpc\.php|[?&](add-to-cart|replytocom)=/

/** The links and images of a page, without what is only a comment or a script. */
export function findLinks(html: string, page: string) {
  const visible = html.replace(
    /<!--[\s\S]*?-->|<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi,
    '',
  )
  const found = new Set<string>()
  for (const [, , attribute] of visible.matchAll(
    /<(a|img)\s((?:[^>"']|"[^"]*"|'[^']*')*)>/gi,
  )) {
    const [, double, single, bare] =
      attribute.match(
        /(?:^|\s)(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i,
      ) ?? []
    const address = (double ?? single ?? bare)
      ?.replace(/&(amp|#0*38|#x0*26);/gi, '&')
      .trim()
    const url = address ? URL.parse(address, page) : null
    if (!url || !/^https?:$/.test(url.protocol) || SKIP.test(url.href)) continue
    found.add(withoutHash(url))
  }
  return [...found]
}

/** Addresses of this computer and its network, which a link on a site must not reach. */
const PRIVATE = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const)
  PRIVATE.addSubnet(network, prefix)
for (const [network, prefix] of [
  ['::', 127],
  ['fc00::', 7],
  ['fe80::', 10],
] as const)
  PRIVATE.addSubnet(network, prefix, 'ipv6')

async function isPrivate(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, '')
  const addresses = isIP(host)
    ? [{ address: host, family: isIP(host) }]
    : await lookup(host, { all: true })
  return addresses.some(({ address, family }) =>
    PRIVATE.check(address, family === 6 ? 'ipv6' : 'ipv4'),
  )
}

/** Follows a link. Null when it works, or when that cannot be said for sure. */
async function findLinkProblem(link: string, site: Site) {
  const { origin } = new URL(site.url)
  let url = new URL(link)
  try {
    for (let step = 0; step < MAX_REDIRECTS; step++) {
      const isOwn = url.origin === origin
      if (!isOwn && (await isPrivate(url.hostname))) return null
      const { status, location } = await ask(url)
      const next = location ? URL.parse(location, url) : null
      if (!next || !/^https?:$/.test(next.protocol))
        return describeStatus(status, isOwn)
      url = next
    }
    return 'Redirects without end'
  } catch (error) {
    const problem = describeFailure(error, url.origin === origin)
    if (problem) await assertOnline()
    return problem
  }
}

async function ask(url: URL) {
  const options = { redirect: 'manual', headers: HEADERS } as const
  const request = async (method: string) => {
    const signal = AbortSignal.timeout(TIMEOUT)
    const response = await fetch(url, { ...options, method, signal })
    await response.body?.cancel()
    const isRedirect = response.status >= 300 && response.status < 400
    return {
      status: response.status,
      location: isRedirect ? response.headers.get('location') : null,
    }
  }
  const answer = await request('HEAD')
  // Not every server knows HEAD.
  return answer.status >= 400 ? request('GET') : answer
}

/** Other websites often refuse programs, so only a clear answer counts there. */
function describeStatus(status: number, isOwn: boolean) {
  if (status === 404 || status === 410) return `Page not found (${status})`
  return isOwn && status >= 500 ? `Answers HTTP ${status}` : null
}

function describeFailure(error: unknown, isOwn: boolean) {
  const { code, cause } = error as {
    code?: string
    cause?: { code?: string }
  }
  if ((code ?? cause?.code) === 'ENOTFOUND')
    return 'This website does not exist any more'
  return isOwn ? 'Does not answer' : null
}
