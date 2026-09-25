import { create } from 'zustand'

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

interface LocaleState {
  locale: Locale
  setLocale: (l: Locale) => void
}

export const useLocaleStore = create<LocaleState>((set) => ({
  locale: detectLocale(),
  setLocale: (locale) => {
    try {
      localStorage.setItem(STORAGE_KEY, locale)
    } catch {
      /* ignore */
    }
    set({ locale })
    document.documentElement.lang = locale
  },
}))

/** Whether a locale has its own translation of a source string (tests, tooling). */
export function hasTranslation(locale: string, source: string): boolean {
  return tables[locale]?.[source] !== undefined
}

/** Translate with the CURRENT locale (non-reactive — toasts, one-shot strings). */
export function tr(source: string): string {
  const { locale } = useLocaleStore.getState()
  return tables[locale]?.[source] ?? source
}

/**
 * Reactive translator for components: re-renders when the locale changes.
 *
 * ```tsx
 * const t = useT()
 * <button>{t('Export')}</button>
 * ```
 */
export function useT(): (source: string) => string {
  const locale = useLocaleStore((s) => s.locale)
  return (source: string) => tables[locale]?.[source] ?? source
}

export function useLocale(): [Locale, (l: Locale) => void] {
  const locale = useLocaleStore((s) => s.locale)
  const setLocale = useLocaleStore((s) => s.setLocale)
  return [locale, setLocale]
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
