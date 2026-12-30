import { spawnSync } from 'node:child_process'
import type { BackupProgram, BackupSettings } from '../../shared/types.ts'
import { WordPressError as UserError } from '../wordpress.ts'

/** The commands of 7-Zip have other names in different packages. */
const COMMANDS = { lzma: ['7zz', '7z', '7za'], zpaq: ['zpaq'] }
const ERRORS = {
  lzma: 'This compression needs 7-Zip, which is not installed on this computer. On Ubuntu: sudo apt install 7zip.',
  zpaq: 'This compression needs zpaq, which is not installed on this computer. On Ubuntu: sudo apt install zpaq.',
}

/** Without arguments they only print their help. */
const findCommand = (program: BackupProgram) =>
  COMMANDS[program].find((command) => !spawnSync(command).error)

export function requireCommand(program: BackupProgram) {
  const command = findCommand(program)
  if (!command) throw new UserError(ERRORS[program])
  return command
}

/** Looks again every time, so a program works right after it is installed. */
export const missingPrograms = () =>
  (['lzma', 'zpaq'] as const).filter((program) => !findCommand(program))

/** The other levels are zstd, which is part of Node. */
export function assertLevelWorks(level: BackupSettings['level']) {
  if (level === 'lzma' || level === 'zpaq') requireCommand(level)
}
