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
      'Elementor MCP belum aktif di situs ini, atau Elementor versi lama. Update Elementor, lalu aktifkan di wp-admin lewat menu Elementor, Elementor MCP.',
    )
  const { content, isError } = await tool.call(args)
  const text = content
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('')
  if (isError) throw new WordPressError(`Elementor menolak: ${text}`)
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
      'Elementor di situs ini belum punya Atomic Editor. Update Elementor dulu.',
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
        'Elementor tidak menyimpan perubahan ini. Coba ubah di wp-admin, menu Elementor.',
      )
    return editor
  })
