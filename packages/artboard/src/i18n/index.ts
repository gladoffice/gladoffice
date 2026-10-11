// SPDX-License-Identifier: Apache-2.0
// Derived from artboard (same author): dictionaries per language, loaded on demand.
import { format, isLang, normalizeLang, type Lang, type Params } from '@gladoffice/i18n'
import { en, type MessageKey } from './en'
import { locale } from './locale.svelte'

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
}

/**
 * Translate into the active language and fill `{name}` placeholders. Reactive where
 * Svelte tracks it (markup, `$derived`), a plain lookup elsewhere (toasts, handlers).
 */
export function t(source: string, params?: Params): string {
  return format(tables[locale.current]?.[source as MessageKey] ?? source, params)
}

/**
 * A stored name as the UI shows it: a name the app gave (a built-in layout, "Default
 * Section", an ink stroke) is an English key and shows in the UI language; a name a
 * person or a file gave stays as it is.
 */
export function shownName(name: string): string {
  return Object.hasOwn(en, name) ? t(name) : name
}

/** Localized field accessor for template metadata (template content exists in en, fr and zh). */
export function localized<
  T extends {
    name: string
    description?: string
    tags: string[]
    i18n?: Record<string, { name?: string; tags?: string[]; description?: string }>
  },
>(meta: T, lang: string): { name: string; description?: string; tags: string[] } {
  const loc = lang === 'en' ? undefined : meta.i18n?.[lang]
  if (!loc) return { name: meta.name, description: meta.description, tags: meta.tags }
  return {
    name: loc.name ?? meta.name,
    description: loc.description ?? meta.description,
    tags: loc.tags ?? meta.tags,
  }
}

export { locale }
