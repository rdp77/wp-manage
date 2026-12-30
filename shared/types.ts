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

export type SearchMetrics = {
  clicks: number
  impressions: number
  /** From 0 to 1. */
  ctr: number
  /** Average position in the results. 1 is the top, 0 means no data. */
  position: number
}

export type SearchRow = SearchMetrics & { key: string }

export type SearchReport = {
  startDate: string
  endDate: string
  current: SearchMetrics
  previous: SearchMetrics
  days: { date: string; clicks: number; impressions: number }[]
  queries: SearchRow[]
  pages: SearchRow[]
}

/** `missing` names what the site still needs before it can report. */
export type SearchResult =
  | { report: SearchReport }
  | { missing: 'connector' | 'site-kit' | 'google-account' }

export type SeoReport = {
  version: string
  /** Published posts and pages, by their Rank Math score. */
  posts: {
    total: number
    good: number
    fair: number
    bad: number
    unscored: number
  }
  worst: {
    id: number
    title: string
    url: string
    editUrl: string | null
    score: number
  }[]
  audit: {
    score: number
    date: string
    complete: boolean
    problems: {
      id: string
      status: 'fail' | 'warning'
      title: string
      detail: string
    }[]
  } | null
}

export type SecurityReport = {
  version: string
  score: number
  maxScore: number
  /** Protections that are off. Level 1 is basic, 3 is advanced. */
  inactive: {
    id: string
    name: string
    level: number
    points: number
    /** Turning this on would lock this app out of the site. */
    blocksThisApp: boolean
  }[]
  lockedIps: { ip: string; user: string; reason: string; until: string }[]
  failedLogins: {
    days: number
    total: number
    ips: { ip: string; attempts: number; latest: string }[]
  }
}

/** A report of a plugin on the site, or what the site lacks for it. */
export type PluginReport<T> =
  { report: T } | { missing: 'connector' | 'plugin' }

export type ChatSummary = { id: number; title: string }

export type RecentChat = ChatSummary & { siteId: number; siteName: string }

export type ClaudeModel = { id: string; name: string }

export type ClaudeSettings = {
  /** The model chosen in this app, or null to use `defaultModel`. */
  model: string | null
  defaultModel: string
}

export type ChatPart =
  | { type: 'text'; text: string }
  | {
      type: 'tool'
      id: string
      name: string
      input: unknown
      result: { isError: boolean; text: string } | null
    }

export type ChatView = {
  id: number
  title: string
  messages: { id: number; role: 'user' | 'assistant'; parts: ChatPart[] }[]
  running: boolean
}

/** Server-sent events of a chat run. `saved` means: reload the chat. */
export type RunEvent =
  | { type: 'delta'; text: string }
  | { type: 'saved' }
  | { type: 'error'; message: string }
