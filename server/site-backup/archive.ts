import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { constants, createZstdDecompress, zstdCompress } from 'node:zlib'
import tar from 'tar-stream'
import { z } from 'zod'
import type { BackupSettings } from '../../shared/types.ts'
import { WordPressError } from '../wordpress.ts'
import { compressLzma, decompressLzma } from './seven-zip.ts'
import { compressZpaq, readZpaq } from './zpaq.ts'

export const FILES = 'files/'
export const DATABASE = 'database.sql'
export const FOREIGN_KEYS = 'foreign.sql'
const MANIFEST = 'manifest.json'

const manifestSchema = z.object({
  format: z.literal(1),
  url: z.string(),
  prefix: z.string(),
  wordpress: z.string(),
  tables: z.array(z.string()),
  /** Size and hash of every entry in the archive, by its name. */
  entries: z.record(
    z.string(),
    z.object({ size: z.number(), sha256: z.string() }),
  ),
  /** What could not be read. */
  skipped: z.array(z.string()),
})
export type Manifest = z.output<typeof manifestSchema>

/** Large enough to find most repetition, small enough to keep four in memory. */
const BLOCK_BYTES = 32 * 1024 * 1024
const PARALLEL = 4

const compress = promisify(zstdCompress)

/** Collects a stream into blocks of the same size. */
async function* toBlocks(source: AsyncIterable<Buffer>) {
  let waiting: Buffer[] = []
  let size = 0
  for await (const bytes of source) {
    waiting.push(bytes)
    size += bytes.length
    if (size < BLOCK_BYTES) continue
    yield Buffer.concat(waiting)
    waiting = []
    size = 0
  }
  if (size) yield Buffer.concat(waiting)
}

/**
 * Compresses several blocks at once. Together they are a normal zstd file. The threads
 * of zstd itself (nbWorkers) are no option: with them Node 24 can cut off the end.
 */
const compressZstd = (level: number) =>
  async function* (source: AsyncIterable<Buffer>) {
    const params = {
      [constants.ZSTD_c_compressionLevel]: level,
      [constants.ZSTD_c_windowLog]: Math.log2(BLOCK_BYTES),
      [constants.ZSTD_c_enableLongDistanceMatching]: 1,
      [constants.ZSTD_c_checksumFlag]: 1,
    }
    const busy: Promise<Buffer>[] = []
    for await (const block of toBlocks(source)) {
      const result = compress(block, { params })
      // Awaited below, maybe after another block has failed.
      result.catch(() => {})
      busy.push(result)
      if (busy.length === PARALLEL) yield await busy.shift()
    }
    for (const result of busy) yield await result
  }

function compressor(
  file: string,
  level: BackupSettings['level'],
  signal: AbortSignal,
) {
  if (level === 'lzma') return compressLzma
  if (level === 'zpaq') return compressZpaq(file, signal)
  return compressZstd(level)
}

/** Writes a .tar in a format that common tools can open too. */
export function createArchive(
  file: string,
  level: BackupSettings['level'],
  signal: AbortSignal,
) {
  const pack = tar.pack()
  const entries: Manifest['entries'] = {}
  const written = pipeline(
    pack,
    compressor(file, level, signal),
    createWriteStream(file, { mode: 0o600 }),
    { signal },
  )
  // The next write reports it.
  written.catch(() => {})

  /** Starts a file. Its size must be known, and all of its bytes must follow. */
  function open(name: string, size: number, mtime = new Date()) {
    const hash = createHash('sha256')
    const sink = pack.entry({ name, size, mtime })
    // `written` reports the same failure.
    sink.on('error', () => {})
    let left = size
    async function write(bytes: Uint8Array) {
      const fitting = bytes.subarray(0, left)
      left -= fitting.length
      hash.update(fitting)
      if (sink.write(fitting)) return
      const drained = new Promise<void>((done) =>
        sink.once('drain', () => done()),
      )
      await Promise.race([drained, written])
    }
    async function close() {
      // The file became shorter while it was read.
      while (left > 0) await write(Buffer.alloc(Math.min(left, 65_536)))
      sink.end(undefined)
      entries[name] = { size, sha256: hash.digest('hex') }
    }
    return { size, write, close }
  }

  async function finish(info: Omit<Manifest, 'entries' | 'format'>) {
    const manifest: Manifest = { format: 1, ...info, entries: { ...entries } }
    const bytes = Buffer.from(JSON.stringify(manifest))
    const entry = open(MANIFEST, bytes.length)
    await entry.write(bytes)
    await entry.close()
    pack.finalize()
    await written
  }

  /** Ends the compression, and closes the file. Does nothing when it is finished. */
  async function discard() {
    pack.destroy()
    await written.catch(() => {})
  }

  return { open, finish, discard }
}

/** The first bytes of a format. A file that is not finished has another name. */
async function startsWith(file: string, magic: string) {
  const end = magic.length - 1
  for await (const bytes of createReadStream(file, { end }))
    return bytes.toString('latin1') === magic
  return false
}

/** Unpacks the .tar inside, whatever the format. */
async function openTar(file: string, signal: AbortSignal) {
  if (await startsWith(file, '7kSt')) return readZpaq(file, signal)
  const packed = createReadStream(file)
  if (await startsWith(file, '\xfd7zXZ\0')) return decompressLzma(packed)
  const unpacked = createZstdDecompress()
  // `pipe` does not pass this on.
  packed.on('error', (error) => unpacked.destroy(error))
  return packed.pipe(unpacked)
}

/** The files in an archive, one after the other. Read each of them to its end. */
export async function* readArchive(file: string, signal: AbortSignal) {
  const extract = tar.extract()
  const read = pipeline(await openTar(file, signal), extract, { signal })
  read.catch(() => {})
  for await (const entry of extract)
    yield { name: entry.header.name, body: entry as AsyncIterable<Buffer> }
  await read
}

/** Reads the whole archive, and refuses it when anything is missing or damaged. */
export async function verifyArchive(
  file: string,
  signal: AbortSignal,
  onBytes: (count: number) => void,
): Promise<Manifest> {
  try {
    const found = new Map<string, string>()
    let text = ''
    for await (const { name, body } of readArchive(file, signal)) {
      const hash = createHash('sha256')
      for await (const bytes of body) {
        if (name === MANIFEST) text += bytes.toString('latin1')
        hash.update(bytes)
        onBytes(bytes.length)
      }
      found.set(name, hash.digest('hex'))
    }
    const manifest = manifestSchema.parse(
      JSON.parse(Buffer.from(text, 'latin1').toString()),
    )
    for (const [name, { sha256 }] of Object.entries(manifest.entries))
      if (found.get(name) !== sha256) throw new Error(`Damaged: ${name}`)
    return manifest
  } catch (error) {
    signal.throwIfAborted()
    // Such as 7-Zip that is missing on this computer.
    if (error instanceof WordPressError) throw error
    console.warn(`Archive ${file} refused:`, error)
    throw new WordPressError('This backup file is damaged or incomplete.')
  }
}
