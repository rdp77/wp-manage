import { findBrokenPage } from './health.ts'
import { WordPressError } from './wordpress.ts'

const RETRY_AFTER = 10_000

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

/** The site worked before a change, and not after it. */
export class SiteBrokenError extends WordPressError {
  /** Whether the site works again, because the change was undone. */
  readonly recovered: boolean
  constructor(message: string, recovered = false) {
    super(message)
    this.recovered = recovered
  }
}

export type Undo = {
  run: () => Promise<unknown>
  /** What is true afterwards, such as "The old version is back". */
  result: string
  /** What else the user should know then. */
  note?: string
  /** Deletes what was kept for it, when the change is judged. */
  finish?: () => Promise<unknown>
}

export type Change<T = unknown> = {
  name: string
  run: () => Promise<T>
  /** Returns how to undo the change, or null when that is impossible. */
  prepare?: () => Promise<Undo | null>
}

/** Makes a change, and undoes it when pages that worked before are broken. */
export async function runChecked<T>(
  { name, run, prepare }: Change<T>,
  pages: string[],
  retryAfter = RETRY_AFTER,
): Promise<T> {
  const undo = (await prepare?.()) ?? null
  try {
    return await runWithUndo(name, run, undo, pages, retryAfter)
  } finally {
    // Failing here changes nothing for visitors. The next start of the app tries it again.
    await undo?.finish?.().catch((error) => {
      console.warn(`Leftovers of ${name} are still on the site:`, error.message)
    })
  }
}

async function runWithUndo<T>(
  name: string,
  run: () => Promise<T>,
  undo: Undo | null,
  pages: string[],
  retryAfter: number,
) {
  // A change that failed can break the site too, so check before reporting either.
  const [outcome] = await Promise.allSettled([run()])
  const broken = await findBrokenPage(pages, retryAfter)
  if (broken) {
    const what = `${name} broke the site (${broken.problem} at ${broken.url}).`
    throw await recover(what, undo, pages, retryAfter)
  }
  if (outcome.status === 'rejected') throw outcome.reason
  return outcome.value
}

/** Undoes the change, and says how that went. */
async function recover(
  what: string,
  undo: Undo | null,
  pages: string[],
  retryAfter: number,
) {
  const manually =
    'Repair it in wp-admin, the hosting panel, or with a backup of your site.'
  if (!undo) return new SiteBrokenError(`${what} ${manually}`)
  try {
    await undo.run()
  } catch (error) {
    return new SiteBrokenError(
      `${what} It could not be undone: ${errorText(error)} ${manually}`,
    )
  }
  if (await findBrokenPage(pages, retryAfter))
    return new SiteBrokenError(
      `${what} ${undo.result}, but the site is still broken. ${manually}`,
    )
  return new SiteBrokenError(
    [what, `${undo.result} and the site works again.`, undo.note]
      .filter(Boolean)
      .join(' '),
    true,
  )
}
