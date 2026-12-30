import {
  type CallToolResult,
  Client,
  StreamableHTTPClientTransport,
  type Tool,
} from '@modelcontextprotocol/client'
import type { Site } from './schema.ts'
import { authorization, WordPressError } from './wordpress.ts'

export type SiteTool = {
  definition: Tool
  readOnly: boolean
  call: (args: Record<string, unknown>) => Promise<CallToolResult>
}

/**
 * The hint alone is not enough: Elementor 4.4 marks tools that delete site
 * parts as read-only. The name has to say so as well.
 */
export const isReadOnly = (tool: Pick<Tool, 'name' | 'annotations'>) =>
  tool.annotations?.readOnlyHint === true &&
  tool.annotations.destructiveHint !== true &&
  /(^|[-_])(get|list|find|read|search|discover)([-_]|$)/.test(tool.name) &&
  !/(^|[-_])(create|update|delete|set|save|write|publish)([-_]|$)/.test(
    tool.name,
  )

async function connect(site: Site, url: string) {
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: {
      headers: { Authorization: authorization(site) },
      redirect: 'error',
    },
  })
  const client = new Client({ name: 'wp-manage', version: '1.0.0' })
  try {
    await client.connect(transport)
    const tools: Tool[] = []
    let cursor: string | undefined
    do {
      const page = await client.listTools({ cursor })
      tools.push(...page.tools)
      cursor = page.nextCursor
    } while (cursor)
    return { client, transport, tools }
  } catch (error) {
    await client.close().catch(() => {})
    const detail = error instanceof Error ? error.message : String(error)
    throw new WordPressError(
      `MCP di ${url} tidak bisa dipakai. Pastikan plugin MCP Adapter atau Elementor MCP aktif. Detail: ${detail.slice(0, 300)}`,
    )
  }
}

/** Connects to the site's MCP servers for the duration of `use`. */
export async function withTools<T>(
  site: Site,
  use: (tools: Map<string, SiteTool>) => Promise<T>,
): Promise<T> {
  const urls = [site.mcpUrl, site.extraMcpUrl].filter((url) => url !== null)
  const settled = await Promise.allSettled(
    urls.map((url) => connect(site, url)),
  )
  const servers = settled.flatMap((s) =>
    s.status === 'fulfilled' ? [s.value] : [],
  )
  try {
    const failed = settled.find((s) => s.status === 'rejected')
    if (failed) throw failed.reason

    const tools = new Map<string, SiteTool>()
    for (const { client, tools: listed } of servers)
      for (const tool of listed)
        if (!tools.has(tool.name))
          tools.set(tool.name, {
            definition: tool,
            readOnly: isReadOnly(tool),
            call: (args) =>
              client.callTool(
                { name: tool.name, arguments: args },
                { timeout: 280_000 },
              ),
          })
    return await use(tools)
  } finally {
    await Promise.all(
      servers.map(async ({ client, transport }) => {
        await transport.terminateSession().catch(() => {})
        await client.close().catch(() => {})
      }),
    )
  }
}
