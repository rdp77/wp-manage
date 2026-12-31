import { HttpError } from './http.ts'

/** A backup only reads the site, and a restore replaces everything on it. */
type Kind = 'backup' | 'change' | 'restore'

/** Work that changes or copies a whole site, by site id. Only one runs on a site at a time. */
const holders = new Map<number, { name: string; kind: Kind }>()

const busy = (name: string) =>
  new HttpError(409, `${name} is still running. Wait until it is done.`)

export function assertSiteFree(siteId: number) {
  const holder = holders.get(siteId)
  if (holder) throw busy(holder.name)
}

export const isSiteBusy = (siteId: number) => holders.has(siteId)

/** Pages can fail for a moment then, which is no outage. */
export function isSiteChanging(siteId: number) {
  const holder = holders.get(siteId)
  return holder !== undefined && holder.kind !== 'backup'
}

/** What is saved on the site now would be lost. */
export function assertNotRestoring(siteId: number) {
  if (holders.get(siteId)?.kind === 'restore')
    throw new HttpError(
      409,
      'This site is being restored from a backup. Wait until it is done.',
    )
}

/** For work on the data of this app itself. */
export function assertSitesFree() {
  for (const { name } of holders.values()) throw busy(name)
}

/** Returns the function that ends the lock. */
export function lockSites(
  siteIds: number[],
  name: string,
  kind: Kind = 'change',
) {
  siteIds.forEach(assertSiteFree)
  for (const id of siteIds) holders.set(id, { name, kind })
  return () => {
    for (const id of siteIds) holders.delete(id)
  }
}

export async function withSiteLock<T>(
  siteId: number,
  name: string,
  run: () => Promise<T>,
  kind?: Kind,
) {
  const release = lockSites([siteId], name, kind)
  try {
    return await run()
  } finally {
    release()
  }
}
