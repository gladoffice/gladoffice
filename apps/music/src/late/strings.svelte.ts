// SPDX-License-Identifier: Apache-2.0
/**
 * The music editor's late strings (docs/spec/music/editor.md, Zoom and system spacing): a
 * dictionary of its own for parts that load after the first open (the status bar's zoom
 * group), loaded with them, so the editor's first open does not carry their words. Every
 * language but English is fetched when first needed; a label shown before it arrived follows.
 */
import { lazyStrings, uiLang } from '@gladoffice/i18n/lazy-strings'
import { en } from './locales/en'

export type LateKey = keyof typeof en
type Strings = Record<LateKey, string>

const dictionary = lazyStrings<Strings>(
  en,
  import.meta.glob<{ default: Strings }>(['./locales/*.ts', '!./locales/en.ts']),
)
const arrived = $state<Record<string, Strings>>({ en })

/** a late string in UI language `code` (English until that language arrives) */
export function lateText(code: string, key: LateKey): string {
  const lang = uiLang(code)
  if (!arrived[lang]) void dictionary.stringsFor(lang).then((s) => (arrived[lang] = s))
  return dictionary.text(arrived[lang] ?? en, lang, key)
}
