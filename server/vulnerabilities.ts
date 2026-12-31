import { z } from 'zod'
import type {
  SecurityIssue,
  SiteStatus,
  VulnerabilityReport,
  VulnerableItem,
} from '../shared/types.ts'
import { getStatus } from './connector.ts'
import { readReport, saveReport } from './reports.ts'
import type { Site } from './schema.ts'

/** A free database without a login. It gets names of plugins and themes, but no site. */
const SOURCE = 'https://www.wpvulnerability.net'
const HOUR = 60 * 60 * 1000
const EVERY = 24 * HOUR
/** Sites share many plugins. */
const REMEMBER = 6 * HOUR
/** After this many failures the source is down, so the rest is not asked. */
const GIVE_UP_AFTER = 3

const issueSchema = z.object({
  operator: z
    .object({
      min_version: z.string().nullish(),
      min_operator: z.string().nullish(),
      max_version: z.string().nullish(),
      max_operator: z.string().nullish(),
    })
    .nullish(),
  source: z
    .array(z.object({ name: z.string(), link: z.string().nullish() }))
    .nullish(),
  // An empty list when unknown.
  impact: z.unknown(),
})
type Issue = z.output<typeof issueSchema>

const answerSchema = z.object({
  error: z.literal(0),
  data: z.object({ vulnerability: z.array(issueSchema).nullable() }),
})

const remembered = new Map<string, { at: number; issues: Issue[] }>()

async function findIssues(path: string) {
  const known = remembered.get(path)
  if (known && Date.now() - known.at < REMEMBER) return known.issues
  const response = await fetch(`${SOURCE}/${path}/`, {
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const { data } = answerSchema.parse(await response.json())
  const issues = data.vulnerability ?? []
  remembered.set(path, { at: Date.now(), issues })
  return issues
}

/** Compares versions such as "1.10" and "1.9.2-beta1". A missing part counts as 0. */
export function compareVersions(a: string, b: string) {
  const split = (version: string) => version.match(/\d+|[a-z]+/gi) ?? []
  const [left, right] = [split(a), split(b)]
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = rank(left[index]) - rank(right[index])
    if (difference) return difference
  }
  return 0
}

/** Letters mean a version before the final one, such as "beta". */
function rank(part = '0') {
  return /^\d/.test(part) ? Number(part) : -1
}

const COMPARE: Record<string, (difference: number) => boolean> = {
  lt: (difference) => difference < 0,
  le: (difference) => difference <= 0,
  gt: (difference) => difference > 0,
  ge: (difference) => difference >= 0,
  eq: (difference) => difference === 0,
}

/** Whether a version is in the range. A limit that is not understood counts as met. */
export function isAffected(version: string, operator: Issue['operator']) {
  const meets = (limit?: string | null, how?: string | null) =>
    !limit || !how || (COMPARE[how]?.(compareVersions(version, limit)) ?? true)
  return (
    meets(operator?.min_version, operator?.min_operator) &&
    meets(operator?.max_version, operator?.max_operator)
  )
}

const SEVERITY: Record<string, SecurityIssue['severity']> = {
  l: 'low',
  m: 'medium',
  h: 'high',
  c: 'critical',
}

function describe({ operator, source, impact }: Issue): SecurityIssue {
  const sources = source ?? []
  // Prefers words over a number such as "CVE-2026-1".
  const best =
    sources.find(({ name }) => !/^[A-Z]+-[\d-]+$/.test(name)) ?? sources[0]
  const { cvss } = (impact ?? {}) as { cvss?: { severity?: string | null } }
  return {
    title: best?.name ?? 'Security problem without a description',
    link: best?.link?.startsWith('https://') ? best.link : null,
    severity: SEVERITY[cvss?.severity ?? ''] ?? null,
    fixedIn:
      operator?.max_operator === 'lt' ? (operator.max_version ?? null) : null,
  }
}

type Installed = Omit<VulnerableItem, 'issues'> & { path: string }

function listInstalled({ core, plugins, themes = [] }: SiteStatus) {
  const { version } = core
  const items: Installed[] = [
    { key: 'core', name: 'WordPress', version, path: `core/${version}` },
  ]
  for (const { file, name, version, self } of plugins)
    if (!self) {
      const slug = file.split('/')[0].replace(/\.php$/, '')
      items.push({
        key: `plugin:${file}`,
        name,
        version,
        path: `plugin/${encodeURIComponent(slug)}`,
      })
    }
  for (const { slug, name, version } of themes)
    items.push({
      key: `theme:${slug}`,
      name,
      version,
      path: `theme/${encodeURIComponent(slug)}`,
    })
  return items
}

/** Looks up everything on a site, also what is not active: its files can still be opened. */
export async function checkVulnerabilities(
  site: Site,
  known?: SiteStatus | null,
) {
  const status = known ?? (await getStatus(site))
  if (!status) return
  const report: VulnerabilityReport = { items: [], unchecked: [] }
  const installed = listInstalled(status)
  for (const { path, ...item } of installed) {
    if (report.unchecked.length >= GIVE_UP_AFTER) {
      report.unchecked.push(item.name)
      continue
    }
    try {
      const issues = (await findIssues(path))
        .filter(({ operator }) => isAffected(item.version, operator))
        .map(describe)
      if (issues.length) report.items.push({ ...item, issues })
    } catch (error) {
      console.warn(`No security data of ${path}:`, error)
      report.unchecked.push(item.name)
    }
  }
  if (report.unchecked.length === installed.length)
    throw new Error(
      'The list of known security problems (wpvulnerability.net) cannot be reached. Try again later.',
    )
  saveReport(site, 'vulnerabilities', report)
}

export async function checkVulnerabilitiesWhenDue(site: Site) {
  const last = readReport(site, 'vulnerabilities')
  if (last && Date.now() - Date.parse(last.checkedAt) < EVERY) return
  await checkVulnerabilities(site)
}
