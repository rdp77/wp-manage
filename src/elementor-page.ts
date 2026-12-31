import type { ChatMessage, ChatPart } from '../shared/types'

type ToolPart = Extract<ChatPart, { type: 'tool' }>

/** The Elementor page a chat changed last. */
export type ElementorPage = {
  postId: number
  /** Changes when Claude changes the page again. */
  changeId: string
  lastChange: 'edit' | 'publish' | 'undo'
}

const CHANGES: Record<string, ElementorPage['lastChange']> = {
  'elementor-create-page': 'edit',
  'elementor-build-composition': 'edit',
  'elementor-manage-elements': 'edit',
  'elementor-update-page-settings': 'edit',
  'elementor-publish-document': 'publish',
  'elementor-manage-revisions': 'undo',
}

function readPostId({ name, input, result }: ToolPart) {
  if (name !== 'elementor-create-page')
    return (input as { post_id?: unknown }).post_id
  try {
    return JSON.parse(result?.text ?? '').id
  } catch {
    return null
  }
}

export function findElementorPage(
  messages: ChatMessage[],
): ElementorPage | null {
  const last = messages
    .flatMap((message) => message.parts)
    .findLast(
      (part): part is ToolPart =>
        part.type === 'tool' &&
        Object.hasOwn(CHANGES, part.name) &&
        part.result?.isError === false,
    )
  const postId = last && Number(readPostId(last))
  if (!last || !postId) return null
  return { postId, changeId: last.id, lastChange: CHANGES[last.name] }
}
