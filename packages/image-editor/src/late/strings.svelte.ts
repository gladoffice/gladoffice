// SPDX-License-Identifier: Apache-2.0
/**
 * The picture editor's late strings (docs/spec/image-editor.md, Budgets): a dictionary of its
 * own for parts that load on use (Image › Rotate by angle…, the Move tool's Transform button,
 * Recognize text and its menu row, the AI option of Content-aware fill), loaded with them, so the editor's first open does not carry their words. Every language but
 * English is fetched when first needed; a label shown before it arrived follows it.
 */
import { lazyStrings, uiLang } from '@gladoffice/i18n/lazy-strings'
import { en } from './locales/en'

export type LateKey = keyof typeof en
type Strings = Record<LateKey, string>

const dictionary = lazyStrings<Strings>(en, import.meta.glob<{ default: Strings }>(['./locales/*.ts', '!./locales/en.ts']))
const arrived = $state<Record<string, Strings>>({ en })

/** the late strings of UI language `code` once its dictionary has arrived (the AI's step names) */
export async function lateTexts(code: string): Promise<(key: LateKey) => string> {
  const lang = uiLang(code)
  const strings = await dictionary.stringsFor(lang)
  return (key) => dictionary.text(strings, lang, key)
}

/** a late string in UI language `code` (English until that language arrives) */
export function lateText(code: string, key: LateKey, params?: Record<string, string | number>): string {
  const lang = uiLang(code)
  if (!arrived[lang]) void dictionary.stringsFor(lang).then((s) => (arrived[lang] = s))
  return dictionary.text(arrived[lang] ?? en, lang, key, params)
}
