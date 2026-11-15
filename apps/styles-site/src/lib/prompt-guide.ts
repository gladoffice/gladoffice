// SPDX-License-Identifier: Apache-2.0
import type { PromptGuide } from '@gladoffice/stylepick/prompt'
import { GUIDE_TITLES, REVIEW_REQUEST, rulesText, type GuideTranslation } from './guide-source'

export { REVIEW_REQUEST }

/** each translated language's guide file, loaded on demand */
const TRANSLATIONS = import.meta.glob<GuideTranslation>('../guides/*.json', { import: 'default' })

/**
 * The design text a style page's prompt ends with (docs/spec/styles-site.md, Prompt): the full
 * design guide by default, the short design rules with "Short design guide", then the request
 * to review, each in the prompt's language where translated, else in English. Each text and
 * translation is a dynamic import, so none is in the page's initial script.
 */
export async function promptGuide(short: boolean, lang = 'en'): Promise<PromptGuide> {
  return guideFrom(await TRANSLATIONS[`../guides/${lang}.json`]?.(), short)
}

// TODO(arch): import the guides through @gladoffice/artboard exports after the Tailwind merge
// (tools/check-imports.mjs ALLOWED)
/** the text from a language's translation where it has it, else the English with its English heading */
export async function guideFrom(
  own: GuideTranslation | undefined,
  short: boolean,
): Promise<PromptGuide> {
  const review = own?.review || REVIEW_REQUEST
  const ending = (text: string) => `${text.trim()}\n\n${review}`
  if (!short) {
    if (own?.guide) return { title: own.guideTitle || GUIDE_TITLES.guide, text: ending(own.guide) }
    const { DESIGN_GUIDE } = await import('../../../../packages/artboard/src/agent/design-guide')
    return { title: GUIDE_TITLES.guide, text: ending(DESIGN_GUIDE) }
  }
  if (own?.rules) return { title: own.rulesTitle || GUIDE_TITLES.rules, text: ending(own.rules) }
  const { DESIGN_RULES } = await import('../../../../packages/artboard/src/agent/design-rules')
  return { title: GUIDE_TITLES.rules, text: ending(rulesText(DESIGN_RULES)) }
}
