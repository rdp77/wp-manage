import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import {
  createReadStream,
  createWriteStream,
  mkdtempSync,
  rmSync,
  symlinkSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { WordPressError as UserError } from '../wordpress.ts'

const TAR = 'backup.tar'
const ARCHIVE = 'backup.zpaq'
export const TEMPORARY = 'zpaq-'

export function assertZpaq() {
  if (spawnSync('zpaq').error)
    throw new UserError(
      'This compression needs zpaq, which is not installed on this computer. On Ubuntu: sudo apt install zpaq.',
    )
}

/**
 * Unlike the others, zpaq cannot work on a stream. So it gets a folder beside the backup,
 * where there is room, and not in /tmp, which can be in memory.
 */
function createFolder(file: string, signal: AbortSignal) {
  assertZpaq()
  const folder = mkdtempSync(join(dirname(file), TEMPORARY))
  return {
    path: (name: string) => join(folder, name),
    async run(...args: string[]) {
      const child = spawn('zpaq', args, {
        cwd: folder,
        stdio: 'ignore',
        signal,
      })
      const [code] = await once(child, 'close')
      if (code !== 0) throw new Error(`zpaq stopped with ${code}.`)
    },
    remove: () => rmSync(folder, { recursive: true, force: true }),
  }
}

/** Method 4 with 4 threads takes about 1.7 GB of memory, also to read it back. */
const THREADS = '-t4'

export const compressZpaq = (file: string, signal: AbortSignal) =>
  async function* (source: AsyncIterable<Buffer>) {
    const folder = createFolder(file, signal)
    try {
      const tar = createWriteStream(folder.path(TAR), { mode: 0o600 })
      await pipeline(source, tar, { signal })
      await folder.run('add', ARCHIVE, TAR, '-m4', THREADS)
      yield* createReadStream(folder.path(ARCHIVE)) as AsyncIterable<Buffer>
    } finally {
      folder.remove()
    }
  }

export async function* readZpaq(file: string, signal: AbortSignal) {
  const folder = createFolder(file, signal)
  try {
    // zpaq wants its own extension, which an unfinished download does not have.
    symlinkSync(resolve(file), folder.path(ARCHIVE))
    await folder.run('extract', ARCHIVE, TAR, THREADS)
    yield* createReadStream(folder.path(TAR)) as AsyncIterable<Buffer>
  } finally {
    folder.remove()
  }
}
