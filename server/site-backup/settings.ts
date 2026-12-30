import { z } from 'zod'
import type { BackupSettings } from '../../shared/types.ts'
import { HttpError } from '../http.ts'
import { decrypt, encrypt } from '../secrets.ts'
import { readSetting, writeSetting } from '../settings.ts'
import { createS3 } from './s3.ts'
import { findSevenZip } from './seven-zip.ts'
import { assertZpaq } from './zpaq.ts'

const required = (message: string) => z.string().trim().min(1, message)

const s3Schema = z.object({
  endpoint: z.union([
    z.literal(''),
    z.url({
      protocol: /^https?$/,
      error: 'Endpoint harus berupa alamat lengkap, diawali https://.',
    }),
  ]),
  region: required('Isi region S3.'),
  bucket: required('Isi nama bucket.'),
  folder: z
    .string()
    .trim()
    .transform((folder) => folder.replace(/^\/+|\/+$/g, '')),
  accessKeyId: required('Isi access key.'),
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
    .number('Isi jumlah backup yang disimpan.')
    .int()
    .min(1, 'Simpan paling sedikit 1 backup.')
    .max(365, 'Simpan paling banyak 365 backup.'),
  s3: s3Schema.nullable(),
})
type Stored = z.output<typeof backupSettingsInput>

const KEY = 'site_backups'
const DEFAULTS: Stored = {
  level: 19,
  destination: 'local',
  schedule: 'off',
  keep: 5,
  s3: null,
}

/** With the secret of S3, so only for the server. */
export function readBackupSettings(): Stored {
  const stored = readSetting(KEY)
  const text = stored && decrypt(stored)
  return text ? backupSettingsInput.parse(JSON.parse(text)) : DEFAULTS
}

export function viewBackupSettings(): BackupSettings {
  const { s3, ...settings } = readBackupSettings()
  if (!s3) return { ...settings, s3 }
  const { secretAccessKey: _, ...visible } = s3
  return { ...settings, s3: visible }
}

/** Fills in the stored secret, but never sends it to another server. */
function completeS3(s3: S3Access): S3Access {
  if (s3.secretAccessKey) return s3
  const before = readBackupSettings().s3
  if (!before || before.endpoint !== s3.endpoint)
    throw new HttpError(400, 'Isi secret key S3.')
  return { ...s3, secretAccessKey: before.secretAccessKey }
}

export async function saveBackupSettings(input: Stored) {
  if (input.level === 'lzma') findSevenZip()
  if (input.level === 'zpaq') assertZpaq()
  const s3 = input.s3 && completeS3(input.s3)
  if (input.destination !== 'local') {
    if (!s3) throw new HttpError(400, 'Isi data S3 dulu.')
    await createS3(s3).check()
  }
  writeSetting(KEY, encrypt(JSON.stringify({ ...input, s3 })))
}
