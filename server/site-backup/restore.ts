import { z } from 'zod'
import { callConnector, getStatus } from '../connector.ts'
import { findBrokenPage } from '../health.ts'
import type { Site } from '../schema.ts'
import { decrypt, encrypt } from '../secrets.ts'
import { readSetting, writeSetting } from '../settings.ts'
import { WordPressError } from '../wordpress.ts'
import {
  type Agent,
  type AgentAccess,
  createAgent,
  createUploader,
} from './agent.ts'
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

/** Compares the site with the backup, so only what differs is sent. */
async function planFiles(
  site: Site,
  manifest: Manifest,
  agent: Agent,
  signal: AbortSignal,
) {
  const { files } = await listFiles(site, signal)
  const present = new Map(files.map(({ path, size }) => [path, size]))
  const wanted = Object.entries(manifest.entries)
    .filter(([name]) => name.startsWith(FILES))
    .map(([name, entry]) => ({ path: name.slice(FILES.length), ...entry }))
    .filter(({ path }) => !KEEP.test(path))
  const hashes = await hashFiles(
    agent,
    wanted
      .filter(({ path, size }) => present.get(path) === size)
      .map(({ path }) => path),
    false,
    signal,
  )
  const known = new Set([
    ...wanted.map(({ path }) => path),
    ...manifest.skipped,
  ])
  return {
    put: wanted
      .filter(({ path, sha256 }) => hashes.get(path) !== sha256)
      .map(({ path }) => path),
    remove: [...present.keys()].filter(
      (path) => !known.has(path) && !KEEP.test(path),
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

const SESSION = 'restore_session'
const sessionSchema = z.object({ url: z.string(), key: z.string() })

const rememberSession = (access: AgentAccess | null) =>
  writeSetting(SESSION, access && encrypt(JSON.stringify(access)))

/** Lets the restored WordPress empty its caches. Returns whether the login still works. */
const wake = (agent: Agent) =>
  agent.call<{ login: boolean }>('wake').then(
    ({ login }) => login,
    (error) => {
      console.warn('The site did not empty its caches:', error.message)
      return true
    },
  )

async function undo(agent: Agent) {
  await agent.finish('rollback')
  await wake(agent)
  await agent.finish('commit')
  rememberSession(null)
}

/** Undoes a restore that this app could not finish, because it was closed. */
export async function undoInterruptedRestore() {
  const stored = readSetting(SESSION)
  if (!stored) return
  const access = sessionSchema.safeParse(JSON.parse(decrypt(stored) || 'null'))
  if (!access.success) return rememberSession(null)
  console.warn('Undoing the restore that was interrupted.')
  await undo(createAgent(access.data))
}

async function startAgent(site: Site, prefix: string, needed: number) {
  const started = await callConnector<
    AgentAccess & { maxUpload: number; freeSpace: number | false | null }
  >(site, 'backup/restore', { prefix })
  if (URL.parse(started.url)?.origin !== new URL(site.url).origin)
    throw new WordPressError(
      `The WordPress address (${started.url}) differs from the site address in this app.`,
    )
  const agent = createAgent(started)
  rememberSession(started)
  if (started.freeSpace && started.freeSpace < needed) {
    await undo(agent)
    throw new WordPressError(
      'The hosting has too little disk space to restore this backup.',
    )
  }
  return { agent, maxUpload: started.maxUpload }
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
  const { agent, maxUpload } = await startAgent(
    site,
    manifest.prefix,
    databaseSize * 2,
  )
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
    const login = await wake(agent)
    const broken = await findBrokenPage([site.url], retryAfter)
    if (broken)
      throw new WordPressError(
        `The site is broken after the restore (${broken.problem}).`,
      )
    await agent.finish('commit')
    rememberSession(null)
    await checkLogin(site, login, progress)
  } catch (error) {
    await giveUp(agent, error)
  }
}

/** Undoes everything, and says so in the error. */
async function giveUp(agent: Agent, cause: unknown): Promise<never> {
  const reason = cause instanceof Error ? cause.message : String(cause)
  try {
    await undo(agent)
  } catch (error) {
    console.error(error)
    throw new WordPressError(
      `${reason} Going back to the earlier state failed too. Restart WP Manage to try it again.`,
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
