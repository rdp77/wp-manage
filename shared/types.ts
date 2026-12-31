export type SiteView = {
  id: number
  name: string
  url: string
  username: string
  /** Null when it is the default one. */
  mcpUrl: string | null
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
  /** Can be put back. Missing in connectors before 1.7.0. */
  previousVersion?: string | null
  self: boolean
  /** Its updates come from GitHub, through this app. */
  fromGithub?: boolean
}

export type GithubPluginView = {
  name: string
  repository: string
  file: string
  isPrivate: boolean
  /** The newest release, or null when it is unknown. */
  version: string | null
  error: string | null
}

export type GithubView = { hasToken: boolean; plugins: GithubPluginView[] }

export type ThemeStatus = {
  slug: string
  name: string
  version: string
  /** In use, also as the parent of the theme in use. */
  active: boolean
  newVersion: string | null
  canUpdate: boolean
  autoUpdate: boolean
  previousVersion: string | null
}

export type SiteStatus = {
  core: {
    version: string
    newVersion: string | null
    databaseOutdated: boolean
  }
  php: string
  plugins: PluginStatus[]
  /** Missing in connectors before 1.9.0. */
  themes?: ThemeStatus[]
}

/** `skipped`: an earlier site broke, so this one was left alone. */
type UpdateState = 'waiting' | 'running' | 'done' | 'failed' | 'skipped'

export type UpdateItem = {
  siteId: number
  state: UpdateState
  /** What happens now. */
  step: string | null
  error: string | null
  /** The site did not work after the update, also when that was undone. */
  brokeSite?: boolean
}

/** An update of one or more sites that runs, or ran last. */
export type UpdateJob = { items: UpdateItem[]; finishedAt: string | null }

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

/** Why the site cannot report from Google. */
export type MissingForGoogle = 'connector' | 'site-kit' | 'google-account'

export type IndexedPage = {
  url: string
  title: string
  indexed: boolean
  /** Google's own words, in English. */
  reason: string
  lastCrawl: string | null
}

export type IndexReport = { total: number; pages: IndexedPage[] }

/** A check that runs, or how the last one ended. */
export type SiteCheck = {
  running: boolean
  checked: number
  /** Null while that is unknown. */
  total: number | null
  missing: MissingForGoogle | null
  error: string | null
}

/** The last complete report of a check, and the check that runs or ran last. */
export type CheckResult<T> = {
  report: T | null
  checkedAt: string | null
  check: SiteCheck | null
}

/** A link or image that does not work, and the pages that have it. */
export type BrokenLink = { url: string; problem: string; pages: string[] }

export type LinkReport = {
  pages: number
  links: number
  broken: BrokenLink[]
  /** The site has more pages than one check reads. */
  isPartial: boolean
}

/** What Google PageSpeed Insights measured on a phone. */
export type PageSpeed = {
  /** From 0 to 100. */
  score: number
  largestPaintMs: number | null
  blockedMs: number | null
  layoutShift: number | null
  advice: { title: string; detail: string; savedMs: number }[]
}

export type SpeedReport = {
  pages: ({ url: string } & ({ speed: PageSpeed } | { error: string }))[]
}

/** A known security problem in the installed version of something. */
export type SecurityIssue = {
  title: string
  link: string | null
  severity: 'low' | 'medium' | 'high' | 'critical' | null
  /** The first version without it. Null when that is unknown or does not exist. */
  fixedIn: string | null
}

export type VulnerableItem = {
  /** As in an update: "core", "plugin:<file>" or "theme:<slug>". */
  key: string
  name: string
  version: string
  issues: SecurityIssue[]
}

export type VulnerabilityReport = {
  items: VulnerableItem[]
  /** Names of what could not be looked up. */
  unchecked: string[]
}

/** A monitor of Uptime Kuma. Uptimes are from 0 to 1, and null in versions before 2.0. */
export type KumaMonitor = {
  id: string
  name: string
  status: 'up' | 'down' | 'pending' | 'maintenance'
  responseMs: number | null
  uptimeDay: number | null
  uptimeMonth: number | null
}

export type KumaView = {
  /** Null when Uptime Kuma is not connected. */
  url: string | null
  hasKey: boolean
  /** Whether this app reports that it runs. */
  push: boolean
  pushError: string | null
  /** Why the monitors could not be read. */
  error: string | null
  /** By site id. */
  sites: Record<number, KumaMonitor[]>
}

/** When this app did not run, so nothing was checked. */
export type Closed = { from: string; to: string }

/** `day` is a date such as "2026-12-30". */
export type IndexPoint = { day: string; indexed: number; total: number }

export type IndexResult =
  { report: IndexReport } | { missing: MissingForGoogle }

/** `missing` names what the site still needs before it can report. */
export type SearchResult =
  { report: SearchReport } | { missing: MissingForGoogle }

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
  worst: SeoPost[]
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

export type SeoFields = {
  title: string
  description: string
  focusKeyword: string
}

export type SeoPost = {
  id: number
  title: string
  url: string
  editUrl: string | null
  score: number
  /** What Rank Math has stored. Empty means: its default. */
  seo: SeoFields
}

export type SeoSuggestion = SeoFields & { postId: number }

export type MergeablePost = {
  id: number
  title: string
  url: string
  focusKeyword: string
  words: number
}

/** Posts about the same subject, as Claude proposes to merge them. */
export type MergeGroup = {
  mainId: number
  otherIds: number[]
  reason: string
  /** What the main post should take over from the others. May be empty. */
  additions: string
}

export type MergeOverview = {
  posts: MergeablePost[]
  merged: { id: number; title: string; url: string; targetTitle: string }[]
  /** Null when Claude has not looked yet. */
  groups: MergeGroup[] | null
}

export type TagArchives = { total: number; indexed: boolean }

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

/** An article in WordPress. */
export type Article = {
  id: number
  title: string
  status: string
  url: string
  editUrl: string | null
}

/** How an article did in Google Search in the last 28 days. */
export type ArticleSearch = {
  clicks: number
  impressions: number
  position: number
}

export type TurnauStatus =
  'idea' | 'queued' | 'processing' | 'done' | 'failed' | 'duplicate'

export type TurnauKeyword = {
  id: number
  keyword: string
  angle?: string
  recipe?: string
  status: TurnauStatus
  score: number
  message: string
  canWrite: boolean
  /** Asked for, but the background run has not begun yet. */
  starting: boolean
  /** Used so far, failed tries included. Missing before connector 1.14.0. */
  tokens?: number
  article: Article | null
}

export type TurnauIdea = {
  keyword: string
  angle: string
  /** The opinion of the AI from 0 to 100, not a search volume. */
  score: number
  reason: string
  good: boolean
  /** Why it would be a duplicate, or empty. */
  exists: string
}

export type TurnauIdeas = {
  topic: string
  /** When it began or ended, in seconds. */
  time: number
  running: boolean
  error: string
  ideas: TurnauIdea[]
}

export type TurnauDay = {
  date: string
  articles: {
    id: number
    time: string
    title: string
    live: boolean
    editUrl: string
  }[]
  /** Publishing times without an article. */
  free: string[]
}

export type TurnauCalendar = {
  month: string
  today: string
  timeZone: string
  days: TurnauDay[]
}

export type TurnauReport = {
  version: string
  /** Why nothing can be written now, or empty. */
  problem: string
  automatic: boolean
  mode: 'draft' | 'schedule' | 'publish'
  current: { keyword: string; step: string } | null
  writtenToday: number
  dailyLimit: number
  tokens: number
  /** 0 means no limit. */
  tokenBudget: number
  counts: Record<TurnauStatus, number>
  /** The last search for keywords. Missing before connector 1.11.0. */
  ideas?: TurnauIdeas | null
  keywords: TurnauKeyword[]
  /** The rest is missing before connector 1.12.0. */
  recipes?: TurnauRecipe[]
  /** Why the queue stopped, or empty. */
  paused?: string
  /** The rest is missing before connector 1.14.0. Hours since WP-Cron should have run, or 0. */
  cronHoursLate?: number
  /** Turnau can improve published articles. */
  canRefresh?: boolean
} & Partial<Paged>

/** Published articles that can do better in Google. */
export type TurnauRefresh = {
  /** Turnau can read Search Console. */
  connected: boolean
  readAt: string | null
  /** The last work in the background. Id 0 is reading Search Console. */
  task: { id: number; time: number; running: boolean; error: string } | null
  /** Articles with a new text that waits for a decision. */
  waiting: Article[]
  candidates: {
    article: Article
    reason: string
    google: ArticleSearch
    /** What people searched for. */
    searches: string[]
  }[]
}

export type TurnauRefreshText = {
  time: number
  /** What is still wrong with the new text, or empty. */
  note: string
  lostLinks: string[]
  lines: { change: 'same' | 'removed' | 'added'; text: string }[]
}

export type TurnauRecipe = {
  id: string
  name: string
  instructions: string
  isDefault: boolean
}

/** Which part of a list this is. */
export type Paged = { total: number; page: number; pages: number }

export type PluginLog = Paged & {
  entries: {
    id: number
    time: string
    level: string
    message: string
    /** The keyword or video it is about, or empty. */
    subject: string
    details: string
  }[]
}

export type ShortsmithStatus =
  | 'pending'
  | 'processing'
  | 'needs_transcript'
  | 'published'
  | 'scheduled'
  | 'drafted'
  | 'dryrun'
  | 'failed'
  | 'duplicate'
  | 'skipped'

export type ShortsmithVideo = {
  videoId: string
  title: string
  status: ShortsmithStatus
  message: string
  canWrite: boolean
  articles: (Article & { language: string; google?: ArticleSearch | null })[]
  /** The rest is missing before connector 1.12.0. */
  transcriptWords?: number
  hasPreview?: boolean
  hasDrafts?: boolean
  missingLanguages?: string[]
  isOutdated?: boolean
  canFixLanguage?: boolean
  /** The rest is missing before connector 1.14.0. Its test result can become the article. */
  canUsePreview?: boolean
  /** A duplicate that can get its article all the same. */
  canWriteAnyway?: boolean
  /** Languages of the articles that the owner changed by hand. */
  editedLanguages?: string[]
  /** "changed" when the title on YouTube is new, "missing" when the video is gone. */
  youtube?: string
}

export type ShortsmithVideoDetails = {
  transcript: string
  canEdit: boolean
  /** The articles of a test run. */
  preview: {
    language: string
    title: string
    description: string
    text: string
  }[]
}

export type ShortsmithReport = {
  version: string
  /** Why nothing can be written now, or empty. */
  problem: string
  automatic: boolean
  running: boolean
  message: string
  /** Names of the jobs that wait. */
  waiting: string[]
  nextRun: string | null
  lastRun: string | null
  tokens: number
  /** 0 means no limit. */
  tokenBudget: number
  counts: Partial<Record<ShortsmithStatus, number>>
  videos: ShortsmithVideo[]
  /** The rest is missing before connector 1.12.0. */
  jobs?: { id: number; label: string }[]
  /** Articles written with an older prompt. */
  outdated?: number
  /** The rest is missing before connector 1.14.0. Updating all old articles leaves out those changed by hand. */
  skipsEdited?: boolean
  /** Null when Search Console is not set up in Shortsmith. */
  google?: {
    updatedAt: string | null
    error: string
    closeToTop: (Article & { google: ArticleSearch })[]
  } | null
} & Partial<Paged>

/** A report of a plugin on the site, or what the site lacks for it. */
export type PluginReport<T> =
  { report: T } | { missing: 'connector' | 'plugin' }

/** A result, and when the site gave it. */
export type Stored<T> = { data: T; checkedAt: string }

export type Uptime = {
  /** Why visitors cannot open the site, or null. */
  error: string | null
  since: string
}

export type Certificate = { expiresAt: string }

export type BackupStatus = {
  /** When the last good backup was made. */
  last: string | null
  /** Why the latest try failed. */
  error: string | null
}

/** The latest stored results, by site id. */
export type Overview = Record<
  number,
  {
    status?: Stored<SiteStatus | null>
    'search-console'?: Stored<SearchResult>
    seo?: Stored<PluginReport<SeoReport>>
    security?: Stored<PluginReport<SecurityReport>>
    uptime?: Stored<Uptime>
    certificate?: Stored<Certificate>
    backup?: Stored<BackupStatus>
    vulnerabilities?: Stored<VulnerabilityReport>
  }
>

export type Activity = {
  id: number
  source: 'app' | 'prompt' | 'monitor'
  action: string
  detail: string | null
  error: string | null
  createdAt: string
}

/** Compression by another program: LZMA by 7-Zip, or zpaq. */
export type BackupProgram = 'lzma' | 'zpaq'

export type BackupSettings = {
  /** A level of zstd, or a smaller and slower format. */
  level: 3 | 12 | 19 | BackupProgram
  destination: 'local' | 's3' | 'both'
  schedule: 'off' | 'daily' | 'weekly'
  /** How many backups of a site stay in each place. */
  keep: number
  /** Also make one before an update of the site. */
  beforeUpdate: boolean
  encrypt: boolean
  s3: {
    /** Empty for Amazon itself. */
    endpoint: string
    region: string
    bucket: string
    folder: string
    accessKeyId: string
  } | null
}

export type BackupSettingsView = BackupSettings & {
  hasPassword: boolean
  /** The programs that are not installed on this computer. */
  missingPrograms: BackupProgram[]
}

export type SiteBackup = {
  name: string
  createdAt: string
  size: number
  local: boolean
  s3: boolean
}

export type SiteBackups = {
  backups: SiteBackup[]
  folder: string
  /** Why the backups in S3 are not in the list. */
  s3Error: string | null
}

/** The backup or restore that runs, or ran last. Bytes are of the present step. */
export type BackupJob = {
  siteId: number
  kind: 'backup' | 'restore'
  step: string
  doneBytes: number
  totalBytes: number
  canCancel: boolean
  finishedAt: string | null
  error: string | null
  /** What the user should know although it worked. */
  notes: string[]
}

export type RestoreResult = {
  sites: number
  /** Sites whose password was encrypted with another key. */
  lockedSites: string[]
  /** Where the replaced data was saved. */
  previous: string
}

/** Elementor's new editor, the only one its MCP tools can fully use. */
export type AtomicEditor = { active: boolean }

/** What a page built with Elementor looks like, with changes that are not live. */
export type PagePreview = { url: string; editUrl: string; html: string }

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

export type ChatMessage = {
  id: number
  role: 'user' | 'assistant'
  parts: ChatPart[]
}

export type ChatView = {
  id: number
  title: string
  messages: ChatMessage[]
  running: boolean
  /** Why the last run failed. */
  error: string | null
}

/** Server-sent events of a chat run. `saved` holds a message that is new or changed. */
export type RunEvent =
  { type: 'delta'; text: string } | { type: 'saved'; message: ChatMessage }

/** What Advanced Database Cleaner found. */
export type DatabaseReport = {
  version: string
  isPremium: boolean
  cleanup: {
    kind: string
    count: number
    size: number
    /** What the plugin leaves, as set there. */
    keepLast: { type: 'days' | 'items'; value: number } | null
  }[]
  tasks: DatabaseTask[]
  frequencies: string[]
}

export type DatabaseTask = {
  id: string
  name: string
  frequency: string
  /** In seconds. */
  start: number
  active: boolean
  kinds: string[]
}

/** Fields that a kind does not have are null. */
export type DatabaseItem = {
  /** How the plugin knows it. */
  key: Record<string, unknown>
  name: string
  size: number | null
  rows: number | null
  overhead: number | null
  posts: number | null
  autoload: string | null
  isExpired: boolean
  nextRun: number | null
  hasNoAction: boolean
  /** Belongs to WordPress itself. */
  isProtected: boolean
}

export type DatabaseItems = Paged & { items: DatabaseItem[] }

/** The cleaning that runs, or ran last since the app started. */
export type DatabaseJob = {
  title: string
  step: string
  finishedAt: string | null
  result: string | null
  error: string | null
}
