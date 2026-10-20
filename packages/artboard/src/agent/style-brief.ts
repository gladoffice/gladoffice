// SPDX-License-Identifier: Apache-2.0
// Visual styles and the AI (docs/spec/agent-editors.md; stylepick.md §8): the style brief
// block of the system prompt. DOM-free: the CLI prints the same block
// (`gladoffice guide style`). The brief's language is stylepick's business: six languages
// have their own text, the others get English with an "answer in the user's language" line.
import type { StyleChoice, StylePickerService } from '../stylepicker/types'

/** the longest brief the system prompt carries */
export const BRIEF_CHARS = 1200

/** The style brief block of the system prompt, or '' without a brief. */
export function styleBriefPrompt(style: StyleChoice, brief: string): string {
  const text = brief.trim()
  if (!text) return ''
  const capped = text.length > BRIEF_CHARS ? `${text.slice(0, BRIEF_CHARS - 1).trimEnd()}…` : text
  return [
    `The document's visual style is "${style.id}". Its brief guides the text you write (tone, length, what to avoid); colours, fonts and decoration are the style's: never imitate them with design_apply.`,
    capped,
  ].join('\n')
}

/**
 * The block for a style through the host's brief in the user's language, or '' when
 * there is none or it fails.
 */
export async function loadStyleBrief(
  picker: Pick<StylePickerService, 'brief'> | null | undefined,
  style: StyleChoice | undefined,
  locale: string,
): Promise<string> {
  if (!style || !picker?.brief) return ''
  try {
    return styleBriefPrompt(style, await picker.brief(style, locale))
  } catch {
    return ''
  }
}
