// SPDX-License-Identifier: Apache-2.0
import type { PromptGuide } from '@gladoffice/stylepick/prompt'
import {
  GUIDE_TITLES,
  REVIEW_REQUEST,
  rulesText,
  type GuideTranslation,
} from '@gladoffice/stylepick/prompt/guide-source'

export { REVIEW_REQUEST }

/** each translated language's guide file, loaded on demand */
const TRANSLATIONS = import.meta.glob<GuideTranslation>('../guides/*.json', { import: 'default' })
/** each translated language's motion guide, loaded only for a video prompt */
const MOTION = import.meta.glob<GuideTranslation>('../guides/motion/*.json', { import: 'default' })

/**
 * The design text a style page's prompt ends with (docs/spec/styles-site.md, Prompt): the full
 * design guide by default, the short design rules with "Short design guide", then the request
 * to review, each in the prompt's language where translated, else in English. Each text and
 * translation is a dynamic import, so none is in the page's initial script.
 */
export async function promptGuide(short: boolean, lang = 'en'): Promise<PromptGuide> {
  return guideFrom(await TRANSLATIONS[`../guides/${lang}.json`]?.(), short)
}

/**
 * Made for Video (styles-site.md, Prompt, Video motion guide): the design text without the
 * review request, then the video motion guide ending with it, so the request stays last.
 */
export async function videoGuides(
  short: boolean,
  lang = 'en',
): Promise<{ guide: PromptGuide; motion: PromptGuide }> {
  const [own, motion] = await Promise.all([
    TRANSLATIONS[`../guides/${lang}.json`]?.(),
    MOTION[`../guides/motion/${lang}.json`]?.(),
  ])
  return { guide: await guideFrom(own, short, false), motion: await motionFrom(own, motion) }
}

/** the text from a language's translation where it has it, else the English with its English heading */
export async function guideFrom(
  own: GuideTranslation | undefined,
  short: boolean,
  review = true,
): Promise<PromptGuide> {
  const request = own?.review || REVIEW_REQUEST
  const ending = (text: string) => (review ? `${text.trim()}\n\n${request}` : text.trim())
  if (!short) {
    if (own?.guide) return { title: own.guideTitle || GUIDE_TITLES.guide, text: ending(own.guide) }
    const { DESIGN_GUIDE } = await import('@gladoffice/artboard/agent/design-guide')
    return { title: GUIDE_TITLES.guide, text: ending(DESIGN_GUIDE) }
  }
  if (own?.rules) return { title: own.rulesTitle || GUIDE_TITLES.rules, text: ending(own.rules) }
  const { DESIGN_RULES } = await import('@gladoffice/artboard/agent/design-rules')
  return { title: GUIDE_TITLES.rules, text: ending(rulesText(DESIGN_RULES)) }
}

/**
 * The video motion guide, tool-neutral, from a language's motion file where it has it, else the English under
 * its English heading, its pointer pictures filled in, ending with the review request.
 */
export async function motionFrom(
  own: GuideTranslation | undefined,
  motion: GuideTranslation | undefined,
): Promise<PromptGuide> {
  const { VIDEO_MOTION_NEUTRAL_SOURCE, withPointers } =
    await import('@gladoffice/artboard/agent/video-motion-guide')
  const text = withPointers(motion?.motion || VIDEO_MOTION_NEUTRAL_SOURCE).trim()
  return {
    title: (motion?.motion && motion.motionTitle) || GUIDE_TITLES.motion,
    text: `${text}\n\n${own?.review || REVIEW_REQUEST}`,
  }
}
