import type { Closed } from '../shared/types.ts'
import { readSetting, writeSetting } from './settings.ts'

const HOUR = 60 * 60 * 1000
/** How long the dashboard tells about it. */
const SHOW_FOR = 24 * HOUR

let last: number | null = null

/** Notes that the app runs, and since when it did not when that took over an hour. */
export function beat(now = Date.now()) {
  // Later beats use the memory: putting back an old database must not look like a break.
  const before = last ?? Date.parse(readSetting('last_seen') ?? '')
  if (now - before > HOUR) {
    const closed: Closed = {
      from: new Date(before).toISOString(),
      to: new Date(now).toISOString(),
    }
    writeSetting('closed', JSON.stringify(closed))
  }
  last = now
  writeSetting('last_seen', new Date(now).toISOString())
}

/** The last time that the app or this computer was off, while that is still news. */
export function readClosed(now = Date.now()): Closed | null {
  const closed = JSON.parse(readSetting('closed') ?? 'null') as Closed | null
  return closed && now - Date.parse(closed.to) < SHOW_FOR ? closed : null
}
