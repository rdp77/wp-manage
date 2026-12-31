import { gzipSync } from 'node:zlib'
import { WordPressError } from '../wordpress.ts'
import { withRetries } from './progress.ts'

export type AgentAccess = { url: string; key: string }

type Answer = { error?: string }

/** The error code when the script is not on the site any more. */
export const AGENT_GONE = 'agent-gone'

/** Talks to the script on the site that restores without WordPress. */
export function createAgent({ url, key }: AgentAccess) {
  async function callOnce<T>(
    action: string,
    fields: Record<string, string>,
    data?: Uint8Array,
  ) {
    const form = new FormData()
    for (const [name, value] of Object.entries({ key, action, ...fields }))
      form.set(name, value)
    // As a compressed upload: firewalls refuse SQL and PHP in normal fields.
    if (data) form.set('data', new Blob([gzipSync(data)]), 'data.gz')
    const response = await fetch(url, {
      method: 'POST',
      body: form,
      redirect: 'manual',
      signal: AbortSignal.timeout(150_000),
    }).catch(() => null)
    const answer = (await response?.json().catch(() => null)) as
      | (T & Answer)
      | null
    if (response?.status === 404)
      throw new WordPressError(
        'The restore script is not on the site any more.',
        AGENT_GONE,
      )
    if (answer?.error)
      throw new WordPressError(`The site refused: ${answer.error}`, 'agent')
    if (!response?.ok || !answer)
      throw new WordPressError(
        `The restore script on the site does not answer${response ? ` (HTTP ${response.status})` : ''}. A security plugin or the hosting may block it.`,
      )
    return answer
  }

  const call = <T>(
    action: string,
    fields: Record<string, string> = {},
    data?: Uint8Array,
  ) => withRetries(() => callOnce<T>(action, fields, data))

  return {
    call,
    /** Repeats an action until the site says that it is done. */
    async finish(action: string) {
      let cursor: number | null = 0
      while (cursor !== null)
        cursor = (
          await call<{ cursor: number | null }>(action, {
            cursor: String(cursor),
          })
        ).cursor
    },
  }
}

export type Agent = ReturnType<typeof createAgent>

/** Collects parts of files, and sends them when a request is full. */
export function createUploader(agent: Agent, maxBytes: number) {
  let waiting: Buffer[] = []
  let size = 0

  async function flush() {
    if (!size) return
    const data = Buffer.concat(waiting)
    waiting = []
    size = 0
    await agent.call('put', {}, data)
  }

  /** `own` files belong to the restore, the others to the site. */
  async function add(path: string, offset: number, bytes: Buffer, own = false) {
    let at = 0
    do {
      const piece = bytes.subarray(at, at + maxBytes)
      const header = Buffer.from(
        JSON.stringify({
          path,
          offset: offset + at,
          length: piece.length,
          own,
        }),
      )
      const length = Buffer.alloc(4)
      length.writeUInt32BE(header.length)
      if (size + piece.length > maxBytes) await flush()
      waiting.push(length, header, piece)
      size += 4 + header.length + piece.length
      at += piece.length
    } while (at < bytes.length)
  }

  return { add, flush }
}
