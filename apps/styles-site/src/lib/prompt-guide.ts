// SPDX-License-Identifier: Apache-2.0
import type { PromptGuide } from '../../../../packages/stylepick/src/prompt/index'

/**
 * The design text a style page's prompt ends with (docs/spec/styles-site.md, Prompt): the full
 * design guide by default, the short design rules with "Short design guide". Each is a dynamic
 * import, so neither is in the page's initial script.
 */
export async function promptGuide(short: boolean): Promise<PromptGuide> {
  if (!short) {
    const { DESIGN_GUIDE } = await import('../../../../packages/artboard/src/agent/design-guide')
    return { title: 'Design guide', text: DESIGN_GUIDE }
  }
  const { DESIGN_RULES } = await import('../../../../packages/artboard/src/agent/design-rules')
  // without the first line, which points the in-app agent to the full guide
  return { title: 'Design rules', text: DESIGN_RULES.slice(DESIGN_RULES.indexOf('\n') + 1) }
}
