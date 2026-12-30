export const formatNumber = (
  value: number,
  options?: Intl.NumberFormatOptions,
) => value.toLocaleString('id-ID', options)

export const formatPercent = (value: number) =>
  formatNumber(value, { style: 'percent', maximumFractionDigits: 1 })

/** A calendar day such as "2026-12-30", whatever the time zone. */
export const formatDay = (date: string) =>
  new Date(date).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })

export const formatTime = (date: string) =>
  new Date(date).toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })

/** A number and its limit, such as "2 dari 3". A limit of 0 means no limit. */
export const formatLimit = (value: number, limit: number) =>
  limit
    ? `${formatNumber(value)} dari ${formatNumber(limit)}`
    : formatNumber(value)
