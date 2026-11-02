// SPDX-License-Identifier: Apache-2.0
/**
 * `@gladoffice/stylepick/prompt`: a style's prompt for an AI that makes something in the style
 * (docs/spec/stylepick.md 8.1). The app fetches `promptPath(id, lang)` and calls `stylePrompt`.
 */
import { DATA_HASH } from '../engine/data-hash'
import { BRIEF_LANGS, briefBucket } from '../picker/brief'
import { PROMPT_EN } from './strings'
import { PROMPT_ES } from './strings-es'
import { PROMPT_FR } from './strings-fr'
import { PROMPT_JA } from './strings-ja'
import { PROMPT_KO } from './strings-ko'
import { PROMPT_ZH } from './strings-zh'
import {
  composePrompt,
  examplesSection,
  type PromptExample,
  type PromptKind,
  type PromptPurpose,
  type PromptStrings,
  type StylePromptData,
} from './style-prompt'

export type { PromptExample, PromptKind, PromptPurpose, StylePromptData } from './style-prompt'
export { STRINGS as PROMPT_STRINGS }

/** Prompts are written in the six fragment languages; others get English and a note. */
export const PROMPT_LANGS = BRIEF_LANGS
const STRINGS: Partial<Record<string, PromptStrings>> = {
  en: PROMPT_EN,
  zh: PROMPT_ZH,
  fr: PROMPT_FR,
  es: PROMPT_ES,
  ja: PROMPT_JA,
  ko: PROMPT_KO,
}
const promptLang = (lang: string) => (STRINGS[lang] ? lang : 'en')

/** `<hash>/prompt/<lang>/<bucket>.json`: `{ [styleId]: StylePromptData }` for that bucket. */
export const promptPath = (id: string, lang: string) =>
  `${DATA_HASH}/prompt/${promptLang(lang)}/${String(briefBucket(id)).padStart(2, '0')}.json`

/** The prompt from a fetched bucket file; '' for a style the file does not hold. */
export function stylePrompt(
  file: Record<string, StylePromptData>,
  id: string,
  o: {
    lang: string
    purpose: PromptPurpose
    kind?: PromptKind
    plan?: boolean
    length?: 'short' | 'full'
    examples?: PromptExample[]
  },
): string {
  const data = file[id]
  if (!data) return ''
  return composePrompt(data, promptStrings(o.lang), o)
}

/** a language's prompt strings: its own, else English with an "answer in" line; English example labels where it has none */
function promptStrings(lang: string): PromptStrings {
  const own = STRINGS[lang]
  const strings = own ?? { ...PROMPT_EN, answerIn: "Answer in the user's language." }
  return strings.examples ? strings : { ...strings, examples: PROMPT_EN.examples }
}

/**
 * A user prompt made without examples (`stylePrompt` in `lang`) with the example links
 * section added, exactly as `stylePrompt` with `examples` would end it (8.1).
 */
export function withExamples(prompt: string, lang: string, examples: readonly PromptExample[]) {
  const links = examplesSection(promptStrings(lang), examples)
  return prompt && links ? `${prompt}\n${links}` : prompt
}
