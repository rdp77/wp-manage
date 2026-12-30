import { createReadStream, createWriteStream, statSync } from 'node:fs'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import {
  type _Object,
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'
import { WordPressError as UserError } from '../wordpress.ts'
import type { Progress } from './progress.ts'
import type { S3Access } from './settings.ts'

const MB = 1024 * 1024
/** S3 allows 10,000 parts. */
const MAX_PARTS = 9000

const REASONS: Record<string, string> = {
  NoSuchBucket: 'Bucket not found.',
  InvalidAccessKeyId: 'Unknown access key.',
  SignatureDoesNotMatch: 'Wrong secret key.',
  AccessDenied:
    'Access denied. This key needs permission to read, write and delete.',
  PermanentRedirect: 'This bucket is in another region.',
  AuthorizationHeaderMalformed: 'This bucket is in another region.',
}

/** Works with Amazon S3 and with services that copy its API. */
export function createS3(access: S3Access) {
  const client = new S3Client({
    region: access.region,
    ...(access.endpoint && { endpoint: access.endpoint, forcePathStyle: true }),
    credentials: {
      accessKeyId: access.accessKeyId,
      secretAccessKey: access.secretAccessKey,
    },
    // Several of those services do not know the newer checksums.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  })
  const Bucket = access.bucket
  const keyOf = (path: string) =>
    [access.folder, path].filter(Boolean).join('/')

  /** Turns every failure into a message for the user. */
  async function attempt<T>(run: () => Promise<T>, signal?: AbortSignal) {
    try {
      return await run()
    } catch (error) {
      signal?.throwIfAborted()
      const { name, message } = error as Error
      throw new UserError(`S3: ${REASONS[name] ?? (message || name)}`)
    }
  }

  const remove = (path: string) =>
    attempt(() =>
      client.send(new DeleteObjectCommand({ Bucket, Key: keyOf(path) })),
    )

  async function list(folder: string) {
    const found: _Object[] = []
    let ContinuationToken: string | undefined
    do {
      const page = await attempt(() =>
        client.send(
          new ListObjectsV2Command({
            Bucket,
            Prefix: keyOf(`${folder}/`),
            ContinuationToken,
          }),
          { abortSignal: AbortSignal.timeout(20_000) },
        ),
      )
      found.push(...(page.Contents ?? []))
      ContinuationToken = page.NextContinuationToken
    } while (ContinuationToken)
    return found.map(({ Key = '', Size = 0 }) => ({
      name: Key.split('/').at(-1) ?? '',
      size: Size,
    }))
  }

  return {
    list,
    remove,
    async upload(path: string, file: string, { signal, add }: Progress) {
      const upload = new Upload({
        client,
        params: { Bucket, Key: keyOf(path), Body: createReadStream(file) },
        partSize: Math.max(16 * MB, Math.ceil(statSync(file).size / MAX_PARTS)),
      })
      let before = 0
      upload.on('httpUploadProgress', ({ loaded = 0 }) => {
        add(loaded - before)
        before = loaded
      })
      const stop = () => upload.abort()
      signal.addEventListener('abort', stop)
      await attempt(() => upload.done(), signal)
      signal.removeEventListener('abort', stop)
    },
    download: (path: string, file: string, { signal, add }: Progress) =>
      attempt(async () => {
        const { Body } = await client.send(
          new GetObjectCommand({ Bucket, Key: keyOf(path) }),
          { abortSignal: signal },
        )
        await pipeline(
          Body as Readable,
          async function* (source) {
            for await (const bytes of source) {
              add(bytes.length)
              yield bytes
            }
          },
          createWriteStream(file, { mode: 0o600 }),
          { signal },
        )
      }, signal),
    /** Checks all rights a backup needs, before the first one depends on them. */
    async check() {
      const path = 'wp-manage-test'
      await attempt(() =>
        client.send(
          new PutObjectCommand({ Bucket, Key: keyOf(path), Body: 'ok' }),
          { abortSignal: AbortSignal.timeout(20_000) },
        ),
      )
      await list('wp-manage')
      await remove(path)
    },
  }
}
