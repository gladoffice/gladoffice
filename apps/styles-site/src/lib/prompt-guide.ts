// SPDX-License-Identifier: Apache-2.0
import type { PromptGuide } from '../../../../packages/stylepick/src/prompt/index'

/**
 * The closing sentence of a style page's prompt (docs/spec/styles-site.md, Prompt; ai.md, Design
 * review): the receiving AI renders, reviews and fixes what it delivered.
 */
export const REVIEW_REQUEST =
  "When you have delivered the piece, render every page if you can (otherwise read your own source), review it against the user's words and this guide (text clipped or crossed, empty areas, leftovers, facts the user did not give or left out), start your next answer with the one Review line and deliver the fixed version."

/**
 * The design text a style page's prompt ends with (docs/spec/styles-site.md, Prompt): the full
 * design guide by default, the short design rules with "Short design guide", then the request
 * to review. Each is a dynamic import, so neither is in the page's initial script.
 */
export async function promptGuide(short: boolean): Promise<PromptGuide> {
  if (!short) {
    const { DESIGN_GUIDE } = await import('../../../../packages/artboard/src/agent/design-guide')
    return { title: 'Design guide', text: `${DESIGN_GUIDE.trim()}\n\n${REVIEW_REQUEST}` }
  }
  const { DESIGN_RULES } = await import('../../../../packages/artboard/src/agent/design-rules')
  // without the first line, which points the in-app agent to the full guide
  const rules = DESIGN_RULES.slice(DESIGN_RULES.indexOf('\n') + 1)
  return { title: 'Design rules', text: `${rules}\n\n${REVIEW_REQUEST}` }
}
