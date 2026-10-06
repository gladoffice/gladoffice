import { locale } from './locale.svelte'

/**
 * Minimal, dependency-free i18n.
 *
 * Natural-key design: the English string IS the key. `t('Export')` returns the
 * translation for the active locale, falling back to the English source when a
 * translation is missing — so untranslated strings degrade gracefully and no
 * en.json needs to exist.
 *
 * Dictionaries register modularly (each feature area ships its own partial
 * dictionary), which lets translations be authored independently and merged at
 * import time. Adding a locale = adding JSON files + one entry in LOCALES.
 */

export const LOCALES = [
  { id: 'en', label: 'English' },
  { id: 'fr', label: 'Français' },
  { id: 'zh', label: '中文' },
] as const

export type Locale = (typeof LOCALES)[number]['id']

const tables: Record<string, Record<string, string>> = {}

/** Merge a partial dictionary into a locale (called at module import time). */
export function registerLocaleDict(locale: string, dict: Record<string, string>): void {
  tables[locale] = { ...tables[locale], ...dict }
}

const STORAGE_KEY = 'oab:locale'

function detectLocale(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved && LOCALES.some((l) => l.id === saved)) return saved as Locale
    const nav = navigator.language.toLowerCase()
    if (nav.startsWith('zh')) return 'zh'
    if (nav.startsWith('fr')) return 'fr'
  } catch {
    /* SSR / privacy mode */
  }
  return 'en'
}

locale.current = detectLocale()
export { locale }

export function setLocale(next: Locale): void {
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    /* ignore */
  }
  locale.current = next
  document.documentElement.lang = next
}

/** Whether a locale has its own translation of a source string (tests, tooling). */
export function hasTranslation(locale: string, source: string): boolean {
  return tables[locale]?.[source] !== undefined
}

/**
 * Translate into the active locale. Reactive where Svelte tracks it (markup, `$derived`),
 * a plain lookup elsewhere (toasts, event handlers).
 */
export function t(source: string): string {
  return tables[locale.current]?.[source] ?? source
}

/** Localized field accessor for template metadata. */
export function localized<
  T extends {
    name: string
    description?: string
    tags: string[]
    i18n?: Record<string, { name?: string; tags?: string[]; description?: string }>
  },
>(meta: T, locale: string): { name: string; description?: string; tags: string[] } {
  if (locale === 'en' || !meta.i18n?.[locale]) {
    return { name: meta.name, description: meta.description, tags: meta.tags }
  }
  const loc = meta.i18n[locale]
  return {
    name: loc.name ?? meta.name,
    description: loc.description ?? meta.description,
    tags: loc.tags ?? meta.tags,
  }
}
