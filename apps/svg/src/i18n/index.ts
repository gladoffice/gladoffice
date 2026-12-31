// SPDX-License-Identifier: Apache-2.0
import { isLang, normalizeLang, type Lang } from '@gladoffice/i18n'
import { en, type EnglishKey } from './en'

type LocaleMap = Record<string, string>
export type TranslationVars = Record<string, string | number>

export interface TranslationMessage {
  key: string
  vars?: TranslationVars
}

type Dictionary = Record<EnglishKey, string>

// English ships with the editor, what only late parts say with them (en-late.ts); every other language is fetched when it is first shown.
export const DICTIONARIES: Record<Exclude<Lang, 'en'>, () => Promise<{ default: Dictionary }>> = {
  ar: () => import('./ar'),
  cs: () => import('./cs'),
  de: () => import('./de'),
  es: () => import('./es'),
  fr: () => import('./fr'),
  he: () => import('./he'),
  hi: () => import('./hi'),
  id: () => import('./id'),
  it: () => import('./it'),
  ja: () => import('./ja'),
  ko: () => import('./ko'),
  ms: () => import('./ms'),
  nl: () => import('./nl'),
  pl: () => import('./pl'),
  pt: () => import('./pt'),
  ru: () => import('./ru'),
  th: () => import('./th'),
  vi: () => import('./vi'),
  zh: () => import('./zh'),
  // generated from zh.ts by tools/zh-tw.mjs
  'zh-TW': () => import('./zh-TW'),
}

const locales = new Map<string, LocaleMap>([['en', en]])

export function registerLocale(code: string, map: LocaleMap): void {
  locales.set(code, map)
}

/** Adds English words that load after the editor (`en-late.ts`). */
export function addEnglish(words: LocaleMap): void {
  locales.set('en', { ...locales.get('en'), ...words })
}

export function getLocaleMap(code: string): LocaleMap | undefined {
  return locales.get(code)
}

/** The dictionary a shell language reads: a GladOffice language code, English for anything else. */
export function resolveLocale(lang: string): Lang {
  return isLang(lang) ? lang : normalizeLang(lang)
}

/**
 * Fetches the dictionary of a language once and registers it; resolves with the code
 * to translate with. Rejects when the fetch fails, so the caller keeps the language it shows.
 */
export async function loadLocale(lang: string): Promise<Lang> {
  const code = resolveLocale(lang)
  if (code === 'en' || locales.has(code)) return code
  const map = (await DICTIONARIES[code]()).default
  locales.set(code, map)
  return code
}

/** A template with its `{name}` placeholders filled; an unknown one stays as written. */
export function fillTemplate(template: string, vars: TranslationVars = {}): string {
  return template.replace(/\{([a-zA-Z][\w]*)\}/g, (placeholder, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : placeholder,
  )
}

export function translate(locale: string, key: string, vars: TranslationVars = {}): string {
  return fillTemplate(locales.get(locale)?.[key] ?? locales.get('en')?.[key] ?? key, vars)
}

export function msg(key: string, vars?: TranslationVars): TranslationMessage {
  return vars ? { key, vars } : { key }
}
