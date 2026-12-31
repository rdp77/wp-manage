import { HttpError } from './http.ts'

/** Work that changes or copies a whole site, by site id. Only one runs on a site at a time. */
const holders = new Map<number, string>()

const busy = (name: string) =>
  new HttpError(409, `${name} is still running. Wait until it is done.`)

export function assertSiteFree(siteId: number) {
  const name = holders.get(siteId)
  if (name) throw busy(name)
}

/** For work on the data of this app itself. */
export function assertSitesFree() {
  for (const name of holders.values()) throw busy(name)
}

/** Returns the function that ends the lock. */
export function lockSites(siteIds: number[], name: string) {
  siteIds.forEach(assertSiteFree)
  for (const id of siteIds) holders.set(id, name)
  return () => {
    for (const id of siteIds) holders.delete(id)
  }
}

export async function withSiteLock<T>(
  siteId: number,
  name: string,
  run: () => Promise<T>,
) {
  const release = lockSites([siteId], name)
  try {
    return await run()
  } finally {
    release()
  }
}
