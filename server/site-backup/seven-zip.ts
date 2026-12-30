import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { pipeline } from 'node:stream/promises'
import { requireCommand } from './programs.ts'

/** Sends a stream through 7-Zip. */
const through = (args: string[]) =>
  async function* (source: AsyncIterable<Buffer>) {
    const child = spawn(
      requireCommand('lzma'),
      [...args, '-txz', '-si', '-so'],
      {
        stdio: ['pipe', 'pipe', 'ignore'],
      },
    )
    const closed = once(child, 'close')
    const input = pipeline(source, child.stdin)
    // Both are awaited below, after the output.
    closed.catch(() => {})
    input.catch(() => {})
    try {
      yield* child.stdout as AsyncIterable<Buffer>
      const [code] = await closed
      if (code !== 0) throw new Error(`7-Zip stopped with ${code}.`)
      await input
    } finally {
      child.kill()
    }
  }

/** LZMA2 with a 128 MB dictionary, for about 1.5 GB of memory. Twice that saves only 0.4% more. */
export const compressLzma = through([
  'a',
  '-mx=9',
  '-mfb=273',
  '-md=128m',
  '-mmt=2',
  'backup.tar',
])

export const decompressLzma = through(['x'])
