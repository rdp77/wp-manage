import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scrypt,
} from 'node:crypto'
import { createReadStream, createWriteStream, statSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { WordPressError as UserError } from '../wordpress.ts'
import type { Progress } from './progress.ts'

/**
 * The format: a mark, the salt of the password, and blocks of AES-256-GCM. The number of
 * a block and whether it is the last one are in its nonce, so blocks cannot be moved,
 * left out or cut off.
 */
const MARK = Buffer.from('WPMENC1\n')
const SALT_BYTES = 16
const HEADER_BYTES = MARK.length + SALT_BYTES
const BLOCK_BYTES = 1024 * 1024
const TAG_BYTES = 16

/** Takes 128 MB of memory and part of a second, which makes guessing slow. */
const deriveKey = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password.normalize(),
      salt,
      32,
      { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  )

function nonce(index: number, isLast: boolean) {
  const bytes = Buffer.alloc(12)
  bytes.writeUInt32BE(index, 7)
  bytes[11] = Number(isLast)
  return bytes
}

/** Blocks of the same size. Only the last one is smaller, and may be empty. */
async function* toBlocks(source: AsyncIterable<Buffer>, size: number) {
  let waiting = Buffer.alloc(0)
  let index = 0
  for await (const bytes of source) {
    waiting = Buffer.concat([waiting, bytes])
    while (waiting.length > size) {
      yield { bytes: waiting.subarray(0, size), nonce: nonce(index++, false) }
      waiting = waiting.subarray(size)
    }
  }
  yield { bytes: waiting, nonce: nonce(index, true) }
}

const readBlocks = (file: string, start = 0) =>
  createReadStream(file, { start, highWaterMark: BLOCK_BYTES })

async function* encrypted(file: string, password: string) {
  const salt = randomBytes(SALT_BYTES)
  const key = await deriveKey(password, salt)
  yield Buffer.concat([MARK, salt])
  for await (const block of toBlocks(readBlocks(file), BLOCK_BYTES)) {
    const cipher = createCipheriv('aes-256-gcm', key, block.nonce)
    yield Buffer.concat([cipher.update(block.bytes), cipher.final()])
    yield cipher.getAuthTag()
  }
}

async function readHeader(file: string) {
  const handle = await open(file)
  try {
    const { buffer, bytesRead } = await handle.read(
      Buffer.alloc(HEADER_BYTES),
      0,
      HEADER_BYTES,
      0,
    )
    if (bytesRead === HEADER_BYTES && buffer.indexOf(MARK) === 0)
      return buffer.subarray(MARK.length)
  } finally {
    await handle.close()
  }
  throw new UserError('This backup file is damaged or incomplete.')
}

async function* decrypted(
  file: string,
  password: string,
  add: Progress['add'],
) {
  const key = await deriveKey(password, await readHeader(file))
  const source = readBlocks(file, HEADER_BYTES)
  for await (const block of toBlocks(source, BLOCK_BYTES + TAG_BYTES)) {
    const end = block.bytes.length - TAG_BYTES
    let bytes: Buffer
    try {
      const cipher = createDecipheriv('aes-256-gcm', key, block.nonce, {
        authTagLength: TAG_BYTES,
      })
      cipher.setAuthTag(block.bytes.subarray(end))
      bytes = Buffer.concat([
        cipher.update(block.bytes.subarray(0, end)),
        cipher.final(),
      ])
    } catch {
      throw new UserError(
        'This backup cannot be decrypted: the password differs, or the file is damaged. Enter the password it was made with in the backup settings.',
      )
    }
    add(bytes.length)
    yield bytes
  }
}

/** Encrypts a file, and reads the result back to be sure. */
export async function encryptFile(
  from: string,
  to: string,
  password: string,
  { signal, step, add }: Progress,
) {
  step('Encrypting')
  await pipeline(
    encrypted(from, password),
    createWriteStream(to, { mode: 0o600 }),
    { signal },
  )
  step('Checking the encryption', statSync(from).size)
  await pipeline(
    decrypted(to, password, add),
    async (source: AsyncIterable<Buffer>) => {
      for await (const _ of source);
    },
    { signal },
  )
}

export async function decryptFile(
  from: string,
  to: string,
  password: string,
  { signal, step, add }: Progress,
) {
  if (!password)
    throw new UserError(
      'This backup is encrypted. Enter its password in the backup settings first.',
    )
  step('Decrypting', statSync(from).size)
  await pipeline(
    decrypted(from, password, add),
    createWriteStream(to, { mode: 0o600 }),
    { signal },
  )
}
