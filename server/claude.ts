import { accessSync, constants, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { dataDir } from './db.ts'
import { WordPressError } from './wordpress.ts'

/** Claude Code keeps its sessions per folder, so this must stay the same. */
export const claudeDir = join(dataDir, 'claude')

function findClaude(): string {
  const candidates = process.env.WP_MANAGE_CLAUDE
    ? [process.env.WP_MANAGE_CLAUDE]
    : [
        ...(process.env.PATH ?? '').split(delimiter).filter(Boolean),
        join(homedir(), '.local/bin'),
      ].map((dir) =>
        join(dir, process.platform === 'win32' ? 'claude.exe' : 'claude'),
      )
  for (const file of candidates)
    try {
      accessSync(file, constants.X_OK)
      return file
    } catch {}
  throw new WordPressError(
    'Claude Code tidak ditemukan di komputer ini. Pasang dulu, lalu jalankan perintah claude di terminal untuk login.',
  )
}

type UserSettings = {
  env?: Record<string, string>
  model?: string
  effortLevel?: string
  apiKeyHelper?: string
}

function readUserSettings(): UserSettings {
  const dir = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude')
  try {
    return JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))
  } catch {
    return {}
  }
}

/**
 * Runs the user's own Claude Code with their login and model, but without
 * their hooks, plugins, permission rules, MCP servers or built-in tools.
 */
export function claudeOptions(): Options {
  const { env, model, effortLevel, apiKeyHelper } = readUserSettings()
  mkdirSync(claudeDir, { recursive: true, mode: 0o700 })
  return {
    pathToClaudeCodeExecutable: findClaude(),
    cwd: claudeDir,
    // Values from settings.json win, as they do in Claude Code itself.
    env: { ...process.env, ...env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
    settingsDelivery: 'initialize',
    settings: { model, effortLevel, apiKeyHelper } as Options['settings'],
    model: process.env.WP_MANAGE_MODEL || undefined,
    settingSources: [],
    strictMcpConfig: true,
    tools: [],
    // Same as --dangerously-skip-permissions: site tools run without asking.
    permissionMode: 'bypassPermissions',
    allowDangerouslySkipPermissions: true,
  }
}
