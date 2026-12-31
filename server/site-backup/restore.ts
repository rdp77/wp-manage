import { getStatus } from '../connector.ts'
import { errorText } from '../error-text.ts'
import { findBrokenPage } from '../health.ts'
import type { Site } from '../schema.ts'
import { WordPressError } from '../wordpress.ts'
import { type Agent, createUploader } from './agent.ts'
import {
  DATABASE,
  FILES,
  FOREIGN_KEYS,
  type Manifest,
  readArchive,
  verifyArchive,
} from './archive.ts'
import { getSiteInfo, listFiles } from './create.ts'
import type { Progress } from './progress.ts'
import {
  clean,
  sessionKey,
  startAgent,
  storeSession,
  undo,
  wake,
} from './session.ts'

export type RestoreParts = { files: boolean; database: boolean }

type Plan = { put: string[]; remove: string[]; tables: string[] }

const HASH_BATCH = 500
const MAX_UPLOAD = 8 * 1024 * 1024
const RETRY_AFTER = 5_000

// The site keeps its own database login, and the connector that does the work.
const KEEP =
  /^wp-config\.php$|^wp-content\/plugins\/wp-manage-connector\/|^wp-content\/wpmc-/

const sameSite = (a: string, b: string) => {
  const address = (url: string) => {
    const { host, pathname } = new URL(url)
    return host.replace(/^www\./, '') + pathname.replace(/\/$/, '')
  }
  return address(a) === address(b)
}

/** The hashes of these files on the site, or of those that wait to replace them. */
async function hashFiles(
  agent: Agent,
  paths: string[],
  waiting: boolean,
  signal: AbortSignal,
) {
  const hashes = new Map<string, string | null>()
  while (hashes.size < paths.length) {
    signal.throwIfAborted()
    const batch = paths.slice(hashes.size, hashes.size + HASH_BATCH)
    const answer = await agent.call<{ hashes: (string | null)[] }>('hash', {
      paths: JSON.stringify(batch),
      ...(waiting && { new: '1' }),
    })
    if (!answer.hashes.length)
      throw new WordPressError('The site could not check its files.')
    for (const [index, hash] of answer.hashes.entries())
      hashes.set(batch[index], hash)
  }
  return hashes
}

/**
 * The files that came after the backup. A folder that could not be read then is skipped as
 * a whole, so what is in it may be older, and stays.
 */
export const findNewFiles = (
  present: string[],
  inBackup: Set<string>,
  skipped: Set<string>,
) =>
  present.filter((path) => {
    if (inBackup.has(path) || KEEP.test(path)) return false
    const names = path.split('/')
    return !names.some((_, index) =>
      skipped.has(names.slice(0, index + 1).join('/')),
    )
  })

/** Compares the site with the backup, so only what differs is sent. */
async function planFiles(
  site: Site,
  manifest: Manifest,
  agent: Agent,
  signal: AbortSignal,
) {
  const { files } = await listFiles(site, signal)
  const present = new Map(files.map(({ path, size }) => [path, size]))
  const skipped = new Set(manifest.skipped)
  const wanted = Object.entries(manifest.entries)
    .filter(([name]) => name.startsWith(FILES))
    .map(([name, entry]) => ({ path: name.slice(FILES.length), ...entry }))
    // Files that changed while they were read are in the archive, but not complete.
    .filter(({ path }) => !KEEP.test(path) && !skipped.has(path))
  const hashes = await hashFiles(
    agent,
    wanted
      .filter(({ path, size }) => present.get(path) === size)
      .map(({ path }) => path),
    false,
    signal,
  )
  return {
    put: wanted
      .filter(({ path, sha256 }) => hashes.get(path) !== sha256)
      .map(({ path }) => path),
    remove: findNewFiles(
      [...present.keys()],
      new Set(wanted.map(({ path }) => path)),
      skipped,
    ),
  }
}

/** Sends the plan, the files that differ, and the database. The site stays as it is. */
async function upload(
  file: string,
  manifest: Manifest,
  plan: Plan,
  agent: Agent,
  maxUpload: number,
  { signal, step, add }: Progress,
) {
  const wanted = new Set(plan.put.map((path) => FILES + path))
  if (plan.tables.length) wanted.add(DATABASE).add(FOREIGN_KEYS)
  step(
    'Sending data to the site',
    [...wanted].reduce((sum, name) => sum + manifest.entries[name].size, 0),
  )
  const uploader = createUploader(agent, Math.min(maxUpload, MAX_UPLOAD))
  await uploader.add('plan.json', 0, Buffer.from(JSON.stringify(plan)), true)
  for await (const { name, body } of readArchive(file, signal)) {
    const own = !name.startsWith(FILES)
    const path = own ? name : name.slice(FILES.length)
    let offset = 0
    for await (const bytes of body) {
      if (!wanted.has(name)) continue
      signal.throwIfAborted()
      await uploader.add(path, offset, bytes, own)
      offset += bytes.length
      add(bytes.length)
    }
    if (wanted.has(name) && offset === 0)
      await uploader.add(path, 0, Buffer.alloc(0), own)
  }
  await uploader.flush()

  step('Checking the data that was sent')
  const hashes = await hashFiles(agent, plan.put, true, signal)
  const damaged = plan.put.find(
    (path) => hashes.get(path) !== manifest.entries[FILES + path].sha256,
  )
  if (damaged)
    throw new WordPressError(
      `File ${damaged} was damaged on the way. Try again.`,
    )
}

/** Puts the site back as it was in the backup, or leaves it as it is now. */
export async function restoreSite(
  site: Site,
  file: string,
  parts: RestoreParts,
  progress: Progress,
  retryAfter = RETRY_AFTER,
) {
  const { step, signal } = progress
  step('Checking the backup')
  const manifest = await verifyArchive(file, signal, progress.add)
  if (!sameSite(manifest.url, site.url))
    throw new WordPressError(`This backup belongs to ${manifest.url}.`)
  await getSiteInfo(site)

  step('Comparing with the site')
  const databaseSize = parts.database ? manifest.entries[DATABASE].size : 0
  const { agent, access, maxUpload } = await startAgent(
    site,
    'backup/restore',
    { prefix: manifest.prefix },
    () => databaseSize * 2,
  )
  let login: boolean
  try {
    const files = parts.files
      ? await planFiles(site, manifest, agent, signal)
      : { put: [], remove: [] }
    const plan = { ...files, tables: parts.database ? manifest.tables : [] }
    await upload(file, manifest, plan, agent, maxUpload, progress)
    if (parts.database) {
      step('Preparing the database')
      await agent.finish('sql')
    }
    progress.lock()
    step('Swapping the site content')
    await agent.finish('swap')
    step('Checking the site')
    login = await wake(agent)
    const broken = await findBrokenPage([site.url], retryAfter)
    if (broken)
      throw new WordPressError(
        `The site is broken after the restore (${broken.problem}).`,
      )
  } catch (error) {
    return giveUp(agent, sessionKey(site.id), error)
  }
  // From here on the old files disappear, so there is no way back.
  storeSession(sessionKey(site.id), { ...access, isDone: true })
  await clean(agent, sessionKey(site.id)).catch((error) =>
    progress.note(
      `The site is restored, but temporary files are left on it. WP Manage tries to delete them again every few minutes. ${error.message}`,
    ),
  )
  await checkLogin(site, login, progress)
}

/** Undoes everything, and says so in the error. */
async function giveUp(
  agent: Agent,
  key: string,
  cause: unknown,
): Promise<never> {
  const reason = errorText(cause)
  try {
    await undo(agent, key)
  } catch (error) {
    console.error(error)
    throw new WordPressError(
      `${reason} Going back to the earlier state failed too. WP Manage tries it again every few minutes, so keep it running.`,
    )
  }
  if (!(cause instanceof WordPressError)) throw cause
  throw new WordPressError(
    `${reason} The site is still as it was before the restore.`,
  )
}

async function checkLogin(site: Site, login: boolean, { note }: Progress) {
  const works = login && (await getStatus(site).catch(() => null))
  if (!works)
    note(
      'WP Manage can no longer log in. Create a new Application Password in wp-admin, then enter it under Settings.',
    )
}
