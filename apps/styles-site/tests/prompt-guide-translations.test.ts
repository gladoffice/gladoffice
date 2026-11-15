// SPDX-License-Identifier: Apache-2.0
// docs/spec/styles-site.md, Prompt, Design guide: translated guides, English fallback, staleness
import { expect, it } from 'vitest'
// TODO(arch): use @gladoffice/artboard exports after the Tailwind merge (check-imports)
import { DESIGN_GUIDE } from '../../../packages/artboard/src/agent/design-guide'
import { DESIGN_RULES } from '../../../packages/artboard/src/agent/design-rules'
import { sourceHash } from '../../../packages/stylepick/tools/prompts/translate-core'
import { guideEnglish, staleGuides } from '../../../packages/stylepick/tools/prompts/translate'
import en from '../src/i18n/en'
import { GUIDE_KEYS, REVIEW_REQUEST, rulesText } from '../src/lib/guide-source'
import { guideFrom, promptGuide } from '../src/lib/prompt-guide'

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
