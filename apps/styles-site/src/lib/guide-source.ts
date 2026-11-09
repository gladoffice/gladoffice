// SPDX-License-Identifier: Apache-2.0
/**
 * The design texts a style page's prompt ends with, as translated (docs/spec/styles-site.md,
 * Prompt, Design guide): `src/guides/<lang>.json` holds a language's copy of the full guide
 * (`DESIGN_GUIDE`), the short rules (`DESIGN_RULES` without its first line), their headings, the
 * closing review request (`REVIEW_REQUEST`) and the short-guide checkbox label, each with the
 * hash of the English it was made from (`source`). Written by `packages/stylepick/tools/prompts/translate.ts merge`; zh-TW is
 * generated from zh (`tools/zh-tw.mjs`). No imports, so the tool reads it under Bun.
 */

/** the English headings of the two texts */
export const GUIDE_TITLES = { guide: 'Design guide', rules: 'Design rules' }

/**
 * The closing sentence of a style page's prompt (docs/spec/styles-site.md, Prompt; ai.md, Design
 * review): the receiving AI renders, reviews and fixes what it delivered.
 */
export const REVIEW_REQUEST =
  "When you have delivered the piece, render every page if you can (otherwise read your own source), review it against the user's words and this guide (text clipped or crossed, empty areas, leftovers, facts the user did not give or left out), start your next answer with the one Review line and deliver the fixed version."

/** the short rules as a prompt carries them: without the first line, which points the in-app agent to the full guide */
export const rulesText = (rules: string) => rules.slice(rules.indexOf('\n') + 1)

/** the translated items of a guide file, in job order; `label` goes to the dictionary's `promptShortGuide` */
export const GUIDE_KEYS = ['guideTitle', 'guide', 'rulesTitle', 'rules', 'review', 'label'] as const
export type GuideKey = (typeof GUIDE_KEYS)[number]

export interface GuideTranslation {
  /** per translated item, a short hash of its English source */
  source: Partial<Record<GuideKey, string>>
  guideTitle?: string
  guide?: string
  rulesTitle?: string
  rules?: string
  review?: string
}
