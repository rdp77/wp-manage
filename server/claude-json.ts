import { query } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { claudeOptions, explainAiError } from './claude.ts'
import { WordPressError } from './wordpress.ts'

/** Asks Claude one question without any tools, and checks its answer. */
export async function askForJson<T extends z.ZodType>(
  systemPrompt: string,
  prompt: string,
  answer: T,
): Promise<z.output<T>> {
  let problem = 'Claude tidak memberi jawaban yang bisa dipakai. Coba lagi.'
  try {
    for await (const message of query({
      prompt,
      options: {
        ...claudeOptions(),
        systemPrompt,
        persistSession: false,
        outputFormat: {
          type: 'json_schema',
          schema: z.toJSONSchema(answer, { target: 'draft-7' }),
        },
      },
    })) {
      if (message.type === 'assistant' && message.error)
        problem = explainAiError(message.error)
      if (message.type === 'result' && message.subtype === 'success') {
        const parsed = answer.safeParse(message.structured_output)
        if (parsed.success && !message.is_error) return parsed.data
      }
    }
  } catch (error) {
    // A run that fails throws after its last message, which explains it better.
    console.error(error)
  }
  throw new WordPressError(problem)
}
