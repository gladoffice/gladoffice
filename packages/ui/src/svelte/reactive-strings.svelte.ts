// SPDX-License-Identifier: Apache-2.0
/**
 * A lazy dictionary (`@gladoffice/i18n/lazy-strings`) whose strings follow their language:
 * `text` gives English until the language's dictionary has arrived, fetches it once, and a
 * label it gave updates when it does (docs/spec/i18n.md). For the dictionaries of parts that
 * load on use (the shell's Settings, the editors' late strings and shortcut lists).
 */
import type { Lang, Params } from '@gladoffice/i18n'
import { lazyStrings, uiLang } from '@gladoffice/i18n/lazy-strings'

export function reactiveStrings<S extends Record<string, string>>(
  en: S,
  loaders: Record<string, () => Promise<{ default: S }>>,
) {
  const dictionary = lazyStrings(en, loaders)
  /** the languages fetched so far (reactive) */
  const arrived = $state<Record<string, S>>({ en })
  /** languages being fetched: one fetch at a time each */
  const fetching = new Set<string>()
  /** fetch `lang` once; a failed fetch (English back) is no arrival and is tried again later */
  const fetchLang = (lang: Lang) => {
    if (fetching.has(lang)) return
    fetching.add(lang)
    void dictionary.stringsFor(lang).then((strings) => {
      fetching.delete(lang)
      if (strings !== en) arrived[lang] = strings
    })
  }

  return {
    /** the language's strings once fetched, for a caller that awaits them */
    stringsFor: dictionary.stringsFor,
    /** `key` in `strings` that `stringsFor` gave */
    textIn: dictionary.text,
    /** `key` in UI language `code`: English until that language's dictionary has arrived */
    text(code: string, key: keyof S, params?: Params): string {
      const lang = uiLang(code)
      if (!arrived[lang]) fetchLang(lang)
      return dictionary.text(arrived[lang] ?? en, lang, key, params)
    },
  }
}
