import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
  type ListToolsResult,
} from '@modelcontextprotocol/sdk/types.js'
import type { SiteTool } from './mcp.ts'

const HOUR = 60 * 60 * 1000

const failure = (text: string): CallToolResult => ({
  content: [{ type: 'text', text }],
  isError: true,
})

/** The only MCP server Claude sees. It forwards calls to the site. */
export function siteServer(
  tools: Map<string, SiteTool>,
  signal: AbortSignal,
): McpSdkServerConfigWithInstance {
  const instance = new McpServer(
    { name: 'site', version: '1.0.0' },
    { capabilities: { tools: {} } },
  )

  async function call(name: string, args: Record<string, unknown>) {
    const tool = tools.get(name)
    if (!tool) return failure(`Unknown tool: ${name}`)
    if (signal.aborted) return failure('The user stopped this run.')
    try {
      return (await tool.call(args)) as CallToolResult
    } catch (error) {
      return failure(error instanceof Error ? error.message : String(error))
    }
  }

  instance.server.setRequestHandler(ListToolsRequestSchema, () => ({
    // Without output schemas: the SDK would check results against them again.
    tools: [...tools.values()].map(
      ({ definition: { name, description, inputSchema } }) => ({
        name,
        description,
        inputSchema,
      }),
    ) as ListToolsResult['tools'],
  }))
  // One at a time: edits to the same page must not overtake each other.
  let queue: Promise<unknown> = Promise.resolve()
  instance.server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
    const result = queue.then(() => call(params.name, params.arguments ?? {}))
    queue = result
    return result
  })

  return { type: 'sdk', name: 'site', instance, timeout: HOUR }
}
