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

export const isOlder = (version: string, than: string) =>
  compareVersions(version, than) < 0
