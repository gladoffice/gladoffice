// SPDX-License-Identifier: Apache-2.0
/**
 * Lazy dictionaries for the viewers and the small editors (docs/spec/i18n.md): English ships
 * with the module, every other language is fetched once, when first needed. Each package
 * keeps its own `import.meta.glob` (Vite resolves it relative to that file) and passes the
 * loaders here.
 */
import { format, isLang, normalizeLang, platformShortcuts, type Lang, type Params } from './index'

/** the UI language for any code (`fr-CA`, `zh-Hant`, …) */
export function uiLang(code: string): Lang {
  return isLang(code) ? code : normalizeLang(code)
}

type Loader<S> = () => Promise<{ default: S }>

/**
 * `stringsFor` and `text` over English and the language files in `loaders` (glob paths
 * such as `./locales/fr.ts`; the file name is the language).
 */
export function lazyStrings<S extends Record<string, string>>(
  en: S,
  loaders: Record<string, Loader<S>>,
) {
  const byLang = new Map(
    Object.entries(loaders).map(([path, load]) => [path.replace(/^.*\/|\.\w+$/g, ''), load]),
  )
  const tables: Partial<Record<Lang, S>> = { en }

  /** the language's strings, fetched once; English where it has none or the fetch fails */
  async function stringsFor(code: string): Promise<S> {
    const lang = uiLang(code)
    const load = byLang.get(lang)
    if (!tables[lang] && load) {
      try {
        tables[lang] = (await load()).default
      } catch {
        // offline or a stale chunk after a deploy: English now, another try next time
      }
    }
    return tables[lang] ?? en
  }

  /**
   * a string in `lang` from `strings`, its shortcuts in the system's form and its
   * `{placeholders}` filled; English for a missing key
   */
  function text(strings: S, lang: Lang, key: keyof S, params?: Params): string {
    return format(platformShortcuts(strings[key] ?? en[key] ?? String(key), lang), params, lang)
  }

  return { stringsFor, text }
}
