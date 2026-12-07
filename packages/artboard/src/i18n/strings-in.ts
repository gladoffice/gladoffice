// SPDX-License-Identifier: Apache-2.0
/**
 * The Design editor's strings in a UI language, for an editor outside the artboard (the Audio
 * editor's sound names, the SVG editor's Basic shapes): only the artboard dictionary of that
 * language is fetched, the same chunk the artboard loads, never the dictionary module with its
 * English table and runes.
 */
import { uiLang } from '@gladoffice/i18n/lazy-strings'

const dictionaries = import.meta.glob<{ default: Record<string, string> }>([
  './locales/*.ts',
  '!./locales/*.test.ts',
])

/**
 * a lookup of `lang`'s strings; English (the key without its context) where it has none or
 * still holds the English placeholder (the key itself, docs/spec/i18n.md)
 */
export async function artboardStringsIn(lang: string): Promise<(key: string) => string> {
  const code = uiLang(lang)
  const load = code === 'en' ? undefined : dictionaries[`./locales/${code}.ts`]
  const table = load ? (await load()).default : {}
  return (key) => {
    const text = table[key]
    return text && text !== key ? text : key.split('|')[0]!
  }
}
