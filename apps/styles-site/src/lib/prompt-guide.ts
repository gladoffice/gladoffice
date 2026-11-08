// SPDX-License-Identifier: Apache-2.0
import type { PromptGuide } from '../../../../packages/stylepick/src/prompt/index'
import { GUIDE_TITLES, rulesText, type GuideTranslation } from './guide-source'

/** each translated language's guide file, loaded on demand */
const TRANSLATIONS = import.meta.glob<GuideTranslation>('../guides/*.json', { import: 'default' })

/**
 * The design text a style page's prompt ends with (docs/spec/styles-site.md, Prompt): the full
 * design guide by default, the short design rules with "Short design guide", in the prompt's
 * language where translated, else in English. Each text and translation is a dynamic import,
 * so none is in the page's initial script.
 */
export async function promptGuide(short: boolean, lang = 'en'): Promise<PromptGuide> {
  return guideFrom(await TRANSLATIONS[`../guides/${lang}.json`]?.(), short)
}

/** the text from a language's translation where it has it, else the English with its English heading */
export async function guideFrom(
  own: GuideTranslation | undefined,
  short: boolean,
): Promise<PromptGuide> {
  if (!short) {
    if (own?.guide) return { title: own.guideTitle || GUIDE_TITLES.guide, text: own.guide }
    const { DESIGN_GUIDE } = await import('../../../../packages/artboard/src/agent/design-guide')
    return { title: GUIDE_TITLES.guide, text: DESIGN_GUIDE }
  }
  if (own?.rules) return { title: own.rulesTitle || GUIDE_TITLES.rules, text: own.rules }
  const { DESIGN_RULES } = await import('../../../../packages/artboard/src/agent/design-rules')
  return { title: GUIDE_TITLES.rules, text: rulesText(DESIGN_RULES) }
}
