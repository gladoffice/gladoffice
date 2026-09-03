import { en } from './en'

export type LocaleMap = Record<string, string>
export type TranslationVars = Record<string, string | number>

export interface TranslationMessage {
  key: string
  vars?: TranslationVars
}

const locales = new Map<string, LocaleMap>()
const listeners = new Set<() => void>()
let currentLocale = 'en'

export function registerLocale(code: string, map: LocaleMap): void {
  locales.set(code, map)
  listeners.forEach((listener) => listener())
}

export function setLocale(locale: string): void {
  if (locale === currentLocale) return
  currentLocale = locale
  listeners.forEach((listener) => listener())
}

export function getLocale(): string {
  return currentLocale
}

export function getRegisteredLocales(): string[] {
  return [...locales.keys()]
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function t(key: string, vars: TranslationVars = {}): string {
  const template = locales.get(currentLocale)?.[key] ?? locales.get('en')?.[key] ?? key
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

registerLocale('en', en)
