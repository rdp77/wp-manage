export type SiteView = {
  id: number
  name: string
  url: string
  username: string
  mcpUrl: string
  extraMcpUrl: string | null
}

export type PluginStatus = {
  file: string
  name: string
  version: string
  active: boolean
  newVersion: string | null
  canUpdate: boolean
  autoUpdate: boolean
  self: boolean
}

export type SiteStatus = {
  core: {
    version: string
    newVersion: string | null
    databaseOutdated: boolean
  }
  php: string
  plugins: PluginStatus[]
}

export type ChatSummary = { id: number; title: string }

export type ChatPart =
  | { type: 'text'; text: string }
  | {
      type: 'tool'
      id: string
      name: string
      input: unknown
      result: { isError: boolean; text: string } | null
    }

export type Approval = { id: string; name: string; input: unknown }

export type ChatView = {
  id: number
  title: string
  messages: { id: number; role: 'user' | 'assistant'; parts: ChatPart[] }[]
  running: boolean
  /** The change that waits for the user, while the chat is running. */
  approval: Approval | null
}

/** Server-sent events of a chat run. `saved` means: reload the chat. */
export type RunEvent =
  | { type: 'delta'; text: string }
  | { type: 'saved' }
  | { type: 'error'; message: string }
