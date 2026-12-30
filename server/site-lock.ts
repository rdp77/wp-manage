import { HttpError } from './http.ts'

/** Long work that changes or copies a whole site. Only one runs at a time. */
let holder: string | null = null

export function assertSitesFree() {
  if (holder)
    throw new HttpError(409, `${holder} masih berjalan. Tunggu sampai selesai.`)
}

/** Returns the function that ends the lock. */
export function lockSites(name: string) {
  assertSitesFree()
  holder = name
  return () => {
    holder = null
  }
}
