// SPDX-License-Identifier: Apache-2.0
// Derived from the design editor (same author): dictionaries per language, loaded on demand.
import {
  format,
  isLang,
  normalizeLang,
  platformShortcuts,
  type Lang,
  type Params,
} from '@gladoffice/i18n'
import { en, type MessageKey } from './en'
import { locale } from './locale.svelte'
import { fetchNamesFor } from './template-names'

/**
 * Natural-key i18n: the English string IS the key. `t('Export')` returns the
 * translation for the active language and falls back to the English source.
 * English ships with the editor; every other language is a separate module,
 * fetched by `setLang()` before the switch, so the UI never shows mixed languages.
 */

type Dict = Record<MessageKey, string>

const loaders = import.meta.glob<{ default: Dict }>(['./locales/*.ts', '!./locales/*.test.ts'])
const tables: Partial<Record<Lang, Dict>> = { en }

/** Map any language code (an `@gladoffice/i18n` code, `fr-CA`, `zh-Hant`, …) to a UI language */
function uiLang(lang: string): Lang {
  return isLang(lang) ? lang : normalizeLang(lang)
}

/** Fetch a language's dictionary (no-op when it is already loaded) and return its code */
async function loadLang(lang: string): Promise<Lang> {
  const code = uiLang(lang)
  if (!tables[code]) {
    const load = loaders[`./locales/${code}.ts`]
    if (load) tables[code] = (await load()).default
  }
  return code
}

/** Switch the UI language once its dictionary has arrived. */
export async function setLang(lang: string): Promise<void> {
  locale.current = await loadLang(lang)
  fetchNamesFor(locale.current)
}

/**
 * Translate into the active language and fill `{name}` placeholders. Reactive where
 * Svelte tracks it (markup, `$derived`), a plain lookup elsewhere (toasts, handlers).
 */
export function t(source: string, params?: Params): string {
  const text = tables[locale.current]?.[source as MessageKey] ?? source
  // `Bold|icon weight`: English shows the word, without its context
  return format(
    platformShortcuts(text === source ? text.split('|')[0]! : text, locale.current),
    params,
    locale.current,
  )
}

/**
 * An interface string in a language other than the active one (an export written in its
 * document's language), its dictionary fetched first; English where it has none.
 */
export async function textIn(lang: string, source: MessageKey): Promise<string> {
  const code = await loadLang(lang)
  const text = tables[code]?.[source] ?? source
  return text === source ? text.split('|')[0]! : text
}

/** Stored names are document content; callers identify built-in UI names explicitly. */
export function shownName(name: string, builtIn = false): string {
  return builtIn ? t(name) : name
}

export { localized } from './localized'

export { locale }
