// SPDX-License-Identifier: Apache-2.0
/**
 * The picture editor's own dictionaries, so every editor and the Picture tab show it in the UI
 * language (docs/spec/i18n.md): English ships with the editor, every other language is
 * fetched when first needed.
 */
import { format, isLang, normalizeLang, type Lang, type Params } from '@gladoffice/i18n'
import { en } from './locales/en'

export type Strings = Record<keyof typeof en, string>
export type Key = keyof typeof en

const loaders = import.meta.glob<{ default: Strings }>(['./locales/*.ts', '!./locales/en.ts'])
const tables: Partial<Record<Lang, Strings>> = { en }

/** the UI language for any code (`fr-CA`, `zh-Hant`, …) */
export function uiLang(code: string): Lang {
  return isLang(code) ? code : normalizeLang(code)
}

/** the language's strings, fetched once; English where it has none */
export async function stringsFor(lang: Lang): Promise<Strings> {
  if (!tables[lang]) {
    const load = loaders[`./locales/${lang}.ts`]
    if (load) tables[lang] = (await load()).default
  }
  return tables[lang] ?? en
}

/** a string in `lang` from `strings`, its `{placeholders}` filled */
export function text(strings: Strings, lang: Lang, key: Key, params?: Params): string {
  return format(strings[key] ?? en[key], params, lang)
}

export { en }
