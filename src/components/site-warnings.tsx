import { formatCount, formatTime } from '@/format'
import type { SiteSummary } from '@/overview'
import { openProblems } from '@/site-status'

const DAY = 24 * 60 * 60 * 1000
/** Most hosts renew a certificate 30 days before its end, so by then something is wrong. */
const WARN_DAYS = 14

function certificateWarning(expiresAt: string) {
  const days = Math.floor((Date.parse(expiresAt) - Date.now()) / DAY)
  if (days < 0) return `The SSL certificate expired ${formatTime(expiresAt)}.`
  if (days > WARN_DAYS) return null
  return `The SSL certificate expires in ${formatCount(days, 'day')} (${formatTime(expiresAt)}). Renew it at your hosting.`
}

/** What the checks in the background found wrong with a site. */
export function SiteWarnings({
  summary: { status, uptime, kuma = [], certificate, backup, vulnerabilities },
}: {
  summary: Pick<
    SiteSummary,
    'status' | 'uptime' | 'kuma' | 'certificate' | 'backup' | 'vulnerabilities'
  >
}) {
  const vulnerable = vulnerabilities
    ? openProblems(
        vulnerabilities.data,
        status && 'data' in status ? status.data : null,
      )
    : []
  const warnings = [
    uptime?.data.error &&
      `Down since ${formatTime(uptime.data.since)}: ${uptime.data.error}.`,
    ...kuma
      .filter((monitor) => monitor.status === 'down')
      .map(({ name }) => `Uptime Kuma reports that "${name}" is down.`),
    certificate && certificateWarning(certificate.data.expiresAt),
    vulnerable.length > 0 &&
      `Known security problems in ${vulnerable.map(({ name, version }) => `${name} ${version}`).join(', ')}. See "Updates" of this site.`,
    backup?.data.error && `The last backup failed. ${backup.data.error}`,
  ].filter((text) => typeof text === 'string')
  return warnings.map((text) => (
    <p key={text} className="wrap-anywhere text-destructive text-sm">
      {text}
    </p>
  ))
}
