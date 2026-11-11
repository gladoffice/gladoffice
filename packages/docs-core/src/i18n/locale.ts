// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { format, platformShortcuts, type Lang, type Params } from '@gladoffice/i18n'
import { en as aiEn } from './ai/en'
import type { zh as aiZh } from './ai/zh'
import { en as appEn, englishOnly } from './app/en'
import type { zh as appZh } from './app/zh'
import { en as ribbonEn } from './ribbon/en'
import type { zh as ribbonZh } from './ribbon/zh'
import { editorStrings } from './strings-editor'
import { tableStrings } from './strings-table'
import { loadShard, type Dictionary } from './shards'
import { AI_LANG_DIRECTIVES } from '../ai/lang-directive'

export type StringKey =
  | keyof typeof appZh
  | keyof typeof ribbonZh
  | keyof typeof tableStrings.zh
  | keyof typeof editorStrings.zh
  | keyof typeof aiZh
  | keyof typeof englishOnly
export type TFunc = (key: StringKey, params?: Params) => string

/**
 * English is bundled with the editor; another language's `ai/`, `app/` and `ribbon/`
 * shards load on demand (docs/spec/editors.md, Docs, First open). The small editor and
 * table tables stay bundled in every language.
 */
const english: Dictionary = {
  ...englishOnly,
  ...appEn,
  ...ribbonEn,
  ...tableStrings.en,
  ...editorStrings.en,
  ...aiEn,
}
/** A loaded language's dictionaries, looked up in order (each shard as its module exports it). */
const loaded: Partial<Record<Lang, Dictionary[]>> = { en: [english] }
const loading = new Map<Lang, Promise<void>>()

/**
 * Loads a language's dictionaries once. A failed load (offline before the chunks were
 * cached) resolves anyway and can be retried: the labels then stay English.
 */
export function loadDocsStrings(lang: Lang): Promise<void> {
  if (loaded[lang]) return Promise.resolve()
  let pending = loading.get(lang)
  if (!pending) {
    pending = Promise.all([
      loadShard('app', lang),
      loadShard('ribbon', lang),
      loadShard('ai', lang),
    ])
      .then(([app, ribbon, ai]) => {
        // a key in two shards takes the later one, as the merged table did
        loaded[lang] = [ai, editorStrings[lang], tableStrings[lang], ribbon, app]
      })
      .catch(() => undefined)
      .finally(() => loading.delete(lang))
    loading.set(lang, pending)
  }
  return pending
}

/** Whether a language's dictionaries are in: a switch to it applies at once. */
export const hasDocsStrings = (lang: Lang): boolean => !!loaded[lang]

/** A label in a loaded language; English while a language has not loaded. */
const lookup = (lang: Lang, key: StringKey, params?: Params): string => {
  let text: string | undefined
  for (const dictionary of loaded[lang] ?? []) if ((text = dictionary[key]) !== undefined) break
  text ??= english[key] ?? String(key)
  return format(platformShortcuts(text, lang), params)
}

// the most recent translation, so a message shown later (the status line) can be
// translated again after a language switch (docs/spec/docs-cross-cutting-ui.md)
let lastText: string | undefined
let lastKey: StringKey | undefined
let lastParams: Params | undefined
/** translator over the whole docs string table; the React and Svelte layers bind it to their live language */
export const translate = (lang: Lang, key: StringKey, params?: Params): string => {
  const text = lookup(lang, key, params)
  lastText = text
  lastKey = key
  lastParams = params
  return text
}
/** The key and values of the latest translation when it produced `text`, else undefined. */
export function translationOf(text: string): { key: StringKey; params?: Params } | undefined {
  return text && text === lastText && lastKey !== undefined
    ? { key: lastKey, ...(lastParams ? { params: lastParams } : {}) }
    : undefined
}

// mirror for non-React modules (pagination, editor extensions, AI tools …);
// set before first render and on every language switch
let moduleLang: Lang = 'zh'
export const getLang = (): Lang => moduleLang
export const setModuleLang = (lang: Lang): void => {
  moduleLang = lang
}
/** module-level translator — components should prefer useI18n().t so they re-render on switch */
export const t: TFunc = (key, params) => translate(moduleLang, key, params)

/** appended to the agent system prompt: replies follow the user's message language, falling back to the UI language */
export function aiLangDirective(): string {
  return AI_LANG_DIRECTIVES[moduleLang]
}

/** BCP-47 locale per UI language, for date/number formatting */
export const DATE_LOCALES: Record<Lang, string> = {
  zh: 'zh-CN',
  en: 'en-US',
  ja: 'ja-JP',
  ko: 'ko-KR',
  fr: 'fr-FR',
  de: 'de-DE',
  es: 'es-ES',
  th: 'th-TH',
  id: 'id-ID',
  ru: 'ru-RU',
  ar: 'ar-SA',
  pt: 'pt-BR',
  it: 'it-IT',
  pl: 'pl-PL',
  cs: 'cs-CZ',
  nl: 'nl-NL',
  ms: 'ms-MY',
  he: 'he-IL',
  hi: 'hi-IN',
  'zh-TW': 'zh-TW',
  vi: 'vi-VN',
}

export interface I18n {
  lang: Lang
  t: TFunc
  /** BCP-47 locale for date/number formatting */
  dateLocale: string
}
