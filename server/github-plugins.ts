import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { GithubView } from '../shared/types.ts'
import { HttpError } from './http.ts'
import { decrypt, encrypt } from './secrets.ts'
import { readSetting, writeSetting } from './settings.ts'

/** Plugins that are not on wordpress.org. Each release has a zip that WordPress can install. */
const PLUGINS = [
  {
    name: 'Turnau',
    repository: 'rdp77/turnau',
    file: 'turnau/turnau.php',
    isPrivate: true,
  },
  {
    name: 'Shortsmith',
    repository: 'rdp77/shortsmith',
    file: 'shortsmith/shortsmith.php',
    isPrivate: false,
  },
]
type GithubPlugin = (typeof PLUGINS)[number]

const TOKEN = 'github_token'
const REMEMBER = 60 * 60_000
const REMEMBER_FAILURE = 5 * 60_000

const mainFile = (file: string) => file.slice(file.lastIndexOf('/'))

/** Looks at the main file only: the folder can be another one, such as "turnau-main". */
export const findGithubPlugin = (file: string) =>
  PLUGINS.find((plugin) => mainFile(plugin.file) === mainFile(file))

const readToken = () => {
  const stored = readSetting(TOKEN)
  return stored ? decrypt(stored) : ''
}

const releaseAnswer = z.object({
  tag_name: z.string(),
  assets: z.array(
    z.object({
      name: z.string(),
      url: z.url(),
      digest: z.string().nullish(),
    }),
  ),
})

type Release = { version: string; url: string; digest?: string | null }

async function ask(
  { name, repository, isPrivate }: Omit<GithubPlugin, 'file'>,
  url: string,
  accept: string,
  token: string,
): Promise<Response> {
  if (isPrivate && !token)
    throw new Error(
      `${name} is in a private repository. Enter a GitHub token on the main dashboard.`,
    )
  // The download redirects to another server. fetch leaves the token out there.
  const response = await fetch(url, {
    headers: {
      Accept: accept,
      'User-Agent': 'wp-manage',
      // Also for a public repository: without it, GitHub allows only 60 requests an hour.
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    signal: AbortSignal.timeout(60_000),
  }).catch(() => {
    throw new Error('GitHub does not answer. Check the internet connection.')
  })
  if (response.ok) return response
  // A token that expired, or is for another repository, must not block what everyone can read.
  if (token && !isPrivate)
    return ask({ name, repository, isPrivate }, url, accept, '')
  if (response.status === 401)
    throw new Error(
      'GitHub refused the token. It may have expired. Enter a new one on the main dashboard.',
    )
  if (response.status === 404)
    throw new Error(
      `No release of ${name} was found.${isPrivate ? ` The token needs access to ${repository}, with the permission "Contents: Read-only".` : ''}`,
    )
  if (response.status === 403 || response.status === 429)
    throw new Error(
      `GitHub refused the request for ${name} (HTTP ${response.status}). There may have been too many. Try again in an hour.`,
    )
  throw new Error(`GitHub answered HTTP ${response.status} for ${name}.`)
}

async function readRelease(
  plugin: GithubPlugin,
  token: string,
): Promise<Release> {
  const response = await ask(
    plugin,
    `https://api.github.com/repos/${plugin.repository}/releases/latest`,
    'application/vnd.github+json',
    token,
  )
  const release = releaseAnswer.parse(await response.json())
  const version = release.tag_name.replace(/^v/, '')
  const zip = `${plugin.file.split('/')[0]}.zip`
  const asset = release.assets.find(({ name }) => name === zip)
  if (!asset)
    throw new Error(`Release ${version} of ${plugin.name} has no ${zip} yet.`)
  return { version, url: asset.url, digest: asset.digest }
}

type Found = { release: Release } | { error: string }
const remembered = new Map<string, { until: number; found: Promise<Found> }>()

/** The newest release, or why it is unknown. Asks GitHub at most once an hour, unless `refresh` is set. */
export function findRelease(plugin: GithubPlugin, refresh = false) {
  const known = remembered.get(plugin.file)
  if (known && !refresh && Date.now() < known.until) return known.found
  const entry = {
    until: Date.now() + REMEMBER,
    found: readRelease(plugin, readToken()).then(
      (release) => ({ release }),
      (error: Error) => {
        entry.until = Date.now() + REMEMBER_FAILURE
        return { error: error.message }
      },
    ),
  }
  remembered.set(plugin.file, entry)
  return entry.found
}

/** The zip of the newest release. */
export async function downloadPlugin(plugin: GithubPlugin) {
  // The zip of a known release may have been replaced meanwhile.
  const found = await findRelease(plugin, true)
  if ('error' in found) throw new HttpError(409, found.error)
  const { version, url, digest } = found.release
  const response = await ask(
    plugin,
    url,
    'application/octet-stream',
    readToken(),
  ).catch((error) => {
    throw new HttpError(409, error.message)
  })
  const bytes = Buffer.from(await response.arrayBuffer())
  const hash = `sha256:${createHash('sha256').update(bytes).digest('hex')}`
  if (digest && digest !== hash)
    throw new HttpError(
      409,
      `The download of ${plugin.name} is damaged. Try again.`,
    )
  return { version, bytes }
}

/** For the pages, so without the token. */
export async function viewGithub(): Promise<GithubView> {
  const plugins = await Promise.all(
    PLUGINS.map(async (plugin) => {
      const { name, repository, file, isPrivate } = plugin
      const found = await findRelease(plugin)
      const result =
        'error' in found
          ? { version: null, error: found.error }
          : { version: found.release.version, error: null }
      return { name, repository, file, isPrivate, ...result }
    }),
  )
  return { hasToken: readToken() !== '', plugins }
}

/** Saves the token only when it opens every private repository. Empty removes it. */
export async function saveGithubToken(token: string) {
  if (token)
    try {
      for (const plugin of PLUGINS.filter(({ isPrivate }) => isPrivate))
        await readRelease(plugin, token)
    } catch (error) {
      throw new HttpError(400, (error as Error).message)
    }
  writeSetting(TOKEN, token ? encrypt(token) : null)
  remembered.clear()
}
