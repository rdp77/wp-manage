import type { ArticleSearch } from '../shared/types'

export const formatNumber = (
  value: number,
  options?: Intl.NumberFormatOptions,
) => value.toLocaleString('en-GB', options)

export const formatPercent = (value: number) =>
  formatNumber(value, { style: 'percent', maximumFractionDigits: 1 })

/** Never rounded up, so "100%" means that there was no outage. */
export const formatUptime = (value: number) =>
  formatNumber(Math.floor(value * 10_000 + 1e-6) / 10_000, {
    style: 'percent',
    maximumFractionDigits: 2,
  })

/** A calendar day such as "2026-12-30", whatever the time zone. */
export const formatDay = (date: string) =>
  new Date(date).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })

/** A day in a calendar, such as "Mon 4". */
export const formatWeekday = (date: string) =>
  new Date(date).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })

/** A month such as "2027-01". */
export const formatMonth = (month: string) =>
  new Date(`${month}-01`).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

export const formatTime = (date: string) =>
  new Date(date).toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })

/** A number with its noun, such as "1 site" or "3 sites". */
export const formatCount = (value: number, noun: string) =>
  `${formatNumber(value)} ${noun}${value === 1 ? '' : 's'}`

export const formatArticleSearch = ({
  clicks,
  impressions,
  position,
}: ArticleSearch) =>
  `Google, 28 days: ${formatCount(clicks, 'click')}, ${formatCount(impressions, 'impression')}, position ${formatNumber(position, { maximumFractionDigits: 1 })}`

const UNITS = ['byte', 'KB', 'MB', 'GB', 'TB']

export function formatBytes(bytes: number) {
  const step = Math.min(
    Math.floor(Math.log10(Math.max(bytes, 1)) / 3),
    UNITS.length - 1,
  )
  const value = bytes / 1000 ** step
  return `${formatNumber(value, { maximumFractionDigits: value < 10 ? 1 : 0 })} ${UNITS[step]}`
}

/** A number and its limit, such as "2 of 3". A limit of 0 means no limit. */
export const formatLimit = (value: number, limit: number) =>
  limit
    ? `${formatNumber(value)} of ${formatNumber(limit)}`
    : formatNumber(value)
