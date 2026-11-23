// SPDX-License-Identifier: Apache-2.0
/**
 * A lazy dictionary (`@gladoffice/i18n/lazy-strings`) whose strings follow their language:
 * `text` gives English until the language's dictionary has arrived, fetches it once, and a
 * label it gave updates when it does (docs/spec/i18n.md). For the dictionaries of parts that
 * load on use (the shell's Settings, the editors' late strings and shortcut lists).
 */
import type { Params } from '@gladoffice/i18n'
import { lazyStrings, uiLang } from '@gladoffice/i18n/lazy-strings'

export function reactiveStrings<S extends Record<string, string>>(
  en: S,
  loaders: Record<string, () => Promise<{ default: S }>>,
) {
  const dictionary = lazyStrings(en, loaders)
  /** the languages fetched so far (reactive) */
  const arrived = $state<Record<string, S>>({ en })

  return {
    /** the language's strings once fetched, for a caller that awaits them */
    stringsFor: dictionary.stringsFor,
    /** `key` in `strings` that `stringsFor` gave */
    textIn: dictionary.text,
    /** `key` in UI language `code`: English until that language's dictionary has arrived */
    text(code: string, key: keyof S, params?: Params): string {
      const lang = uiLang(code)
      if (!arrived[lang]) void dictionary.stringsFor(lang).then((s) => (arrived[lang] = s))
      return dictionary.text(arrived[lang] ?? en, lang, key, params)
    },
  }
}
