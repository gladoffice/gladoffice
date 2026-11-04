// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { createI18n, format, platformShortcuts, type Lang, type Params } from '@gladoffice/i18n'
import { strings } from './strings'
import { englishOnly } from './app/en'
import { AI_LANG_DIRECTIVES } from '../ai/lang-directive'

/** translator over the whole docs string table; the React and Svelte layers bind it to their live language */
const translated = createI18n(strings)
export const translate = (lang: Lang, key: StringKey, params?: Params): string =>
  key in englishOnly
    ? format(platformShortcuts(englishOnly[key as keyof typeof englishOnly], lang), params, lang)
    : translated(lang, key as keyof typeof strings.zh, params)

export type StringKey = keyof typeof strings.zh | keyof typeof englishOnly
export type TFunc = (key: StringKey, params?: Params) => string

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
