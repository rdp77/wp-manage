import type { AtomicEditor } from '../shared/types.ts'
import { type SiteTool, withTools } from './mcp.ts'
import type { Site } from './schema.ts'
import { WordPressError } from './wordpress.ts'

/** Calls a tool of Elementor MCP and returns its answer. */
export async function callElementor<T>(
  tools: Map<string, SiteTool>,
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const tool = tools.get(`elementor-${name}`)
  if (!tool)
    throw new WordPressError(
      'Elementor MCP is not active on this site, or Elementor is outdated. Update Elementor, then turn it on in wp-admin under Elementor, Elementor MCP.',
    )
  const { content, isError } = await tool.call(args)
  const text = content
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('')
  if (isError) throw new WordPressError(`Elementor refused: ${text}`)
  return JSON.parse(text)
}

async function readAtomicEditor(
  tools: Map<string, SiteTool>,
): Promise<AtomicEditor> {
  const { atomic_editor: editor } = await callElementor<{
    atomic_editor?: { active: boolean }
  }>(tools, 'list-experiments')
  if (!editor)
    throw new WordPressError(
      'Elementor on this site has no Atomic Editor yet. Update Elementor first.',
    )
  return { active: editor.active }
}

export const getAtomicEditor = (site: Site) => withTools(site, readAtomicEditor)

/** Returns the state the site reports afterwards. */
export const setAtomicEditor = (site: Site, active: boolean) =>
  withTools(site, async (tools) => {
    await callElementor(tools, 'manage-experiments', {
      action: active ? 'enable_atomic_editor' : 'disable_atomic_editor',
    })
    const editor = await readAtomicEditor(tools)
    if (editor.active !== active)
      throw new WordPressError(
        'Elementor did not save this change. Try it in wp-admin, in the Elementor menu.',
      )
    return editor
  })
