import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

// Outside the project, so a copy of the database or project is useless alone.
const keyFile =
  process.env.WP_MANAGE_KEY_FILE ?? join(homedir(), '.config/wp-manage/key')
const PREFIX = 'v1:'
const IV_BYTES = 12
const TAG_BYTES = 16

let cachedKey: Buffer | undefined

function getKey() {
  cachedKey ??= readKey() ?? createKey()
  return cachedKey
}

function readKey() {
  try {
    return Buffer.from(readFileSync(keyFile, 'utf8'), 'base64')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
}

function createKey() {
  const key = randomBytes(32)
  mkdirSync(dirname(keyFile), { recursive: true, mode: 0o700 })
  // Never replaces a key that another process made in the meantime.
  writeFileSync(keyFile, key.toString('base64'), { mode: 0o600, flag: 'wx' })
  return key
}

export function encrypt(text: string) {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', getKey(), iv)
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  return (
    PREFIX + Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
  )
}

/** Returns an empty text when the key is gone, so the user can enter the secret again. */
export function decrypt(stored: string) {
  const bytes = Buffer.from(stored.slice(PREFIX.length), 'base64')
  try {
    const iv = bytes.subarray(0, IV_BYTES)
    const decipher = createDecipheriv('aes-256-gcm', getKey(), iv, {
      authTagLength: TAG_BYTES,
    })
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES))
    return (
      decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES), undefined, 'utf8') +
      decipher.final('utf8')
    )
  } catch (error) {
    console.error(`A stored secret cannot be read with ${keyFile}.`, error)
    return ''
  }
}
