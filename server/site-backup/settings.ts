import { z } from 'zod'
import type { BackupSettingsView } from '../../shared/types.ts'
import { HttpError } from '../http.ts'
import { decrypt, encrypt } from '../secrets.ts'
import { readSetting, writeSetting } from '../settings.ts'
import { assertLevelWorks, missingPrograms } from './programs.ts'
import { createS3 } from './s3.ts'

const required = (message: string) => z.string().trim().min(1, message)

const s3Schema = z.object({
  endpoint: z.union([
    z.literal(''),
    z.url({
      protocol: /^https?$/,
      error: 'The endpoint must be a full address that starts with https://.',
    }),
  ]),
  region: required('Enter the S3 region.'),
  bucket: required('Enter the bucket name.'),
  folder: z
    .string()
    .trim()
    .transform((folder) => folder.replace(/^\/+|\/+$/g, '')),
  accessKeyId: required('Enter the access key.'),
  secretAccessKey: z.string().trim(),
})
export type S3Access = z.output<typeof s3Schema>

export const backupSettingsInput = z.object({
  level: z.union([
    z.literal(3),
    z.literal(12),
    z.literal(19),
    z.literal('lzma'),
    z.literal('zpaq'),
  ]),
  destination: z.enum(['local', 's3', 'both']),
  schedule: z.enum(['off', 'daily', 'weekly']),
  keep: z
    .number('Enter how many backups to keep.')
    .int()
    .min(1, 'Keep at least 1 backup.')
    .max(365, 'Keep at most 365 backups.'),
  s3: s3Schema.nullable(),
  // Settings of older versions do not have these.
  beforeUpdate: z.boolean().default(false),
  encrypt: z.boolean().default(false),
  /** Stays when encryption is turned off, to restore the backups that have it. */
  password: z
    .string()
    .refine(
      (password) => !password || password.length >= 12,
      'Use at least 12 characters for the backup password.',
    )
    .default(''),
})
type Stored = z.output<typeof backupSettingsInput>

const KEY = 'site_backups'
const DEFAULTS: Stored = {
  level: 19,
  destination: 'local',
  schedule: 'off',
  keep: 5,
  s3: null,
  beforeUpdate: false,
  encrypt: false,
  password: '',
}

/** With the password and the secret of S3, so only for the server. */
export function readBackupSettings(): Stored {
  const stored = readSetting(KEY)
  const text = stored && decrypt(stored)
  return text ? backupSettingsInput.parse(JSON.parse(text)) : DEFAULTS
}

export function viewBackupSettings(): BackupSettingsView {
  const { s3, password, ...stored } = readBackupSettings()
  const settings = {
    ...stored,
    hasPassword: password !== '',
    missingPrograms: missingPrograms(),
  }
  if (!s3) return { ...settings, s3 }
  const { secretAccessKey: _, ...visible } = s3
  return { ...settings, s3: visible }
}

/** Fills in the stored secret, but never sends it to another server. */
function completeS3(s3: S3Access): S3Access {
  if (s3.secretAccessKey) return s3
  const before = readBackupSettings().s3
  if (!before || before.endpoint !== s3.endpoint)
    throw new HttpError(400, 'Enter the S3 secret key.')
  return { ...s3, secretAccessKey: before.secretAccessKey }
}

export async function saveBackupSettings(input: Stored) {
  assertLevelWorks(input.level)
  const s3 = input.s3 && completeS3(input.s3)
  const password = input.password || readBackupSettings().password
  if (input.encrypt && !password)
    throw new HttpError(400, 'Enter a password for the encryption.')
  if (input.destination !== 'local') {
    if (!s3) throw new HttpError(400, 'Enter the S3 details first.')
    await createS3(s3).check()
  }
  writeSetting(KEY, encrypt(JSON.stringify({ ...input, s3, password })))
}
