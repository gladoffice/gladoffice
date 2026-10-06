import { en } from './en'
import { fr } from './fr'
import { zhCN } from './zh-CN'
import { locale } from './locale.svelte'

export const LOCALE_STORAGE_KEY = 'svg-editor.locale'

export type LocaleMap = Record<string, string>
export type TranslationVars = Record<string, string | number>

export interface TranslationMessage {
  key: string
  vars?: TranslationVars
}

const locales = new Map<string, LocaleMap>()
const listeners = new Set<() => void>()

export function registerLocale(code: string, map: LocaleMap): void {
  locales.set(code, map)
  listeners.forEach((listener) => listener())
}

export function setLocale(code: string): void {
  if (code === locale.current) return
  locale.current = code
  listeners.forEach((listener) => listener())
}

export function getLocale(): string {
  return locale.current
}

export function getRegisteredLocales(): string[] {
  return [...locales.keys()]
}

export function getLocaleMap(code: string): LocaleMap | undefined {
  return locales.get(code)
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function t(key: string, vars: TranslationVars = {}): string {
  const template = locales.get(locale.current)?.[key] ?? locales.get('en')?.[key] ?? key
  return template.replace(/\{([a-zA-Z][\w]*)\}/g, (placeholder, name: string) => (
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : placeholder
  ))
}

export function msg(key: string, vars?: TranslationVars): TranslationMessage {
  return vars ? { key, vars } : { key }
}

export function translateMessage(message: TranslationMessage): string {
  return t(message.key, message.vars)
}

function readStoredLocale(): string | null {
  try {
    return localStorage.getItem(LOCALE_STORAGE_KEY)
  } catch {
    return null
  }
}

/** Stored choice first, then the browser language: zh* → zh-CN, fr* → fr, else en. */
export function detectDefaultLocale(): string {
  const stored = readStoredLocale()
  if (stored && locales.has(stored)) return stored
  const language = (typeof navigator === 'undefined' ? '' : navigator.language ?? '').toLowerCase()
  if (language.startsWith('zh')) return 'zh-CN'
  if (language.startsWith('fr')) return 'fr'
  return 'en'
}

/** Applies the persisted or detected locale; call once at app start. */
export function initLocale(): void {
  setLocale(detectDefaultLocale())
}

/** Applies and persists an explicit choice from the View → Language switcher. */
export function chooseLocale(code: string): void {
  setLocale(code)
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, code)
  } catch {
    // A read-only or unavailable storage area only costs the preference.
  }
}

registerLocale('en', en)
registerLocale('fr', fr)
registerLocale('zh-CN', zhCN)
