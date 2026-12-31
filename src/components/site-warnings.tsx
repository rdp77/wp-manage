import { formatCount, formatTime } from '@/format'
import type { SiteSummary } from '@/overview'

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
  summary: { uptime, certificate, backup },
}: {
  summary: Pick<SiteSummary, 'uptime' | 'certificate' | 'backup'>
}) {
  const warnings = [
    uptime?.data.error &&
      `Down since ${formatTime(uptime.data.since)}: ${uptime.data.error}.`,
    certificate && certificateWarning(certificate.data.expiresAt),
    backup?.data.error && `The last backup failed. ${backup.data.error}`,
  ].filter((text) => typeof text === 'string')
  return warnings.map((text) => (
    <p key={text} className="wrap-anywhere text-destructive text-sm">
      {text}
    </p>
  ))
}
