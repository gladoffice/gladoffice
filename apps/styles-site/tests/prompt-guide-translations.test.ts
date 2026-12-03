// SPDX-License-Identifier: Apache-2.0
// docs/spec/styles-site.md, Prompt, Design guide: translated guides, English fallback, staleness
import { expect, it } from 'vitest'
import { DESIGN_GUIDE } from '@gladoffice/artboard/agent/design-guide'
import { DESIGN_RULES } from '@gladoffice/artboard/agent/design-rules'
import { sourceHash } from '../../../packages/stylepick/tools/prompts/translate-core'
import { guideEnglish, staleGuides } from '../../../packages/stylepick/tools/prompts/translate'
import en from '../src/i18n/en'
import { GUIDE_KEYS, REVIEW_REQUEST, rulesText } from '@gladoffice/stylepick/prompt/guide-source'
import { guideFrom, motionFrom, promptGuide } from '../src/lib/prompt-guide'
import {
  VIDEO_MOTION_NEUTRAL,
  VIDEO_MOTION_NEUTRAL_SOURCE,
  ARROW_POINTER_SRC,
} from '@gladoffice/artboard/agent/video-motion-guide'

it('the guide and rules follow the prompt language where translated, else English', async () => {
  const own = {
    source: { guideTitle: 'a', guide: 'b', rules: 'c' },
    guideTitle: 'Leitfaden',
    guide: 'Der ganze Leitfaden.',
    rules: 'Die Regeln.',
    review: 'Prüfe es.',
  }
  expect(await guideFrom(own, false)).toEqual({
    title: 'Leitfaden',
    text: 'Der ganze Leitfaden.\n\nPrüfe es.',
  })
  // a translated text without its heading keeps the English heading
  expect(await guideFrom(own, true)).toEqual({
    title: 'Design rules',
    text: 'Die Regeln.\n\nPrüfe es.',
  })
  // without a translated review request, the English one
  expect(await guideFrom({ source: {}, guide: 'Leitfaden.' }, false)).toEqual({
    title: 'Design guide',
    text: `Leitfaden.\n\n${REVIEW_REQUEST}`,
  })
  expect(await guideFrom({ source: {} }, false)).toEqual({
    title: 'Design guide',
    text: `${DESIGN_GUIDE.trim()}\n\n${REVIEW_REQUEST}`,
  })
  expect(await promptGuide(true, 'xx')).toEqual({
    title: 'Design rules',
    text: `${rulesText(DESIGN_RULES)}\n\n${REVIEW_REQUEST}`,
  })
})

it('the exported guide, rules and motion guide name no GladOffice tool, CLI, MCP or check', async () => {
  // owner rule, 2026-12-02: an exported prompt or guide assumes GladOffice is not installed
  const ours =
    /GladOffice|gladoffice|\bMCP\b|\bCLI\b|design[_ ](?:check|read|apply)|\bnpx\b|\bmcp install\b|\bguide design\b|ffmpeg/i
  for (const short of [false, true])
    expect((await guideFrom(undefined, short)).text, `short ${short}`).not.toMatch(ours)
  expect((await motionFrom(undefined, undefined)).text).not.toMatch(ours)
})

it('the motion guide follows the prompt language where translated, else English', async () => {
  // styles-site.md, Prompt, Video motion guide
  const own = { source: {}, review: 'Prüfe es.' }
  const motion = {
    source: { motionTitle: 'a', motion: 'b' },
    motionTitle: 'Bewegung',
    motion: 'Der Leitfaden.\n   Pfeil: {arrowSrc}',
  }
  expect(await motionFrom(own, motion)).toEqual({
    title: 'Bewegung',
    text: `Der Leitfaden.\n   Pfeil: ${ARROW_POINTER_SRC}\n\nPrüfe es.`,
  })
  // without its translation, the English guide under the English heading
  expect(await motionFrom(undefined, { source: {}, motionTitle: 'Bewegung' })).toEqual({
    title: 'Video motion guide',
    text: `${VIDEO_MOTION_NEUTRAL.trim()}\n\n${REVIEW_REQUEST}`,
  })
  // the translators get the guide with its pointer pictures as placeholders
  const english = guideEnglish()
  expect(english.motion).toBe(VIDEO_MOTION_NEUTRAL_SOURCE)
  expect(english.motion).toContain('{arrowSrc}')
  expect(english.motion).toContain('{handSrc}')
  expect(english.motion).not.toContain('data:image')
})

it('every design guide translation was made from the English as it is now', () => {
  const english = guideEnglish()
  expect(Object.keys(english)).toEqual([...GUIDE_KEYS])
  expect(english.label).toBe(en.promptShortGuide)
  expect(english.rules).toBe(rulesText(DESIGN_RULES))
  expect(english.review).toBe(REVIEW_REQUEST)
  expect(sourceHash(english.guide)).toMatch(/^[0-9a-f]{8}$/)
  expect(
    staleGuides(),
    'run `bun tools/prompts/translate.ts stale` in packages/stylepick to list what to retranslate',
  ).toEqual([])
})
