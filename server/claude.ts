import { accessSync, constants, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import {
  type ModelInfo,
  type Options,
  query,
} from '@anthropic-ai/claude-agent-sdk'
import { eq } from 'drizzle-orm'
import type { ClaudeModel, ClaudeSettings } from '../shared/types.ts'
import { dataDir, db } from './db.ts'
import { settings } from './schema.ts'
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

const MODEL_KEY = 'claude_model'

const chosenModel = () =>
  db.select().from(settings).where(eq(settings.key, MODEL_KEY)).get()?.value ??
  null

/** The model Claude Code itself would use, in its own order of precedence. */
function defaultModel() {
  const { env, model } = readUserSettings()
  return (
    process.env.WP_MANAGE_MODEL ||
    env?.ANTHROPIC_MODEL ||
    process.env.ANTHROPIC_MODEL ||
    model ||
    'default'
  )
}

export const getClaudeSettings = (): ClaudeSettings => ({
  model: chosenModel(),
  defaultModel: defaultModel(),
})

export function setModel(model: string | null) {
  if (model === null)
    db.delete(settings).where(eq(settings.key, MODEL_KEY)).run()
  else
    db.insert(settings)
      .values({ key: MODEL_KEY, value: model })
      .onConflictDoUpdate({ target: settings.key, set: { value: model } })
      .run()
}

/** Includes the id, because several models can share a display name. */
function modelName({ value, resolvedModel, displayName }: ModelInfo) {
  if (resolvedModel && resolvedModel !== value)
    return `${value} (${resolvedModel})`
  return displayName === value ? value : `${displayName} (${value})`
}

/** The models Claude Code offers for the user's account or gateway. */
export async function listModels(): Promise<ClaudeModel[]> {
  const abortController = new AbortController()
  const { signal } = abortController
  // Keeps the session open without sending a prompt, so this costs nothing.
  async function* noPrompt() {
    await new Promise((done) => signal.addEventListener('abort', done))
  }
  const timer = setTimeout(() => abortController.abort(), 30_000)
  const session = query({
    prompt: noPrompt(),
    options: { ...claudeOptions(), abortController },
  })
  try {
    const models = new Map<string, ClaudeModel>()
    for (const model of await session.supportedModels())
      if (model.value !== 'default' && !models.has(model.value))
        models.set(model.value, { id: model.value, name: modelName(model) })
    return [...models.values()]
  } catch (error) {
    console.error(error)
    throw new WordPressError(
      'Daftar model tidak bisa diambil dari Claude Code. Pastikan perintah claude bisa dijalankan di terminal.',
    )
  } finally {
    clearTimeout(timer)
    abortController.abort()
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
    // Always explicit: a resumed session would otherwise keep its old model.
    model: chosenModel() ?? defaultModel(),
    settingSources: [],
    strictMcpConfig: true,
    tools: [],
    // Same as --dangerously-skip-permissions: site tools run without asking.
    permissionMode: 'bypassPermissions',
    allowDangerouslySkipPermissions: true,
  }
}
