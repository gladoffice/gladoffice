// SPDX-License-Identifier: Apache-2.0
// The developer docs' translations (docs/spec/docs-site.md, Languages). A page's prose is a
// list of units (lib/model.ts); a language's translation of a page is
// `content/<lang>/<page>.json`, `{ "<unit id>": "<text>" }`, the id the first 16 hex digits of
// the English unit's SHA-256, so a changed English unit is untranslated again. A language is
// published only when it is delivered: its UI dictionary (i18n/<lang>.ts) and every unit of
// every page. Until then it has no page, no sitemap and no hreflang entry. Pure.
import { createHash } from 'node:crypto'
import type { DocsPage } from './model'
import { EN_STRINGS, type DocsStrings } from '../i18n/strings'

/** a unit's id: the first 16 hex digits of its text's SHA-256 */
export const unitId = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)

/** a page's translation file name: `home`, `file-formats`, `file-formats--glad` */
export const pageFile = (id: string) => (id ? id.replace(/\//g, '--') : 'home')

/** the translations: language → page file → unit id → text */
export type Translations = Record<string, Record<string, Record<string, string>>>

/** the units of `pages` a language lacks, page by page, and its missing UI strings */
export function untranslated(
  pages: readonly DocsPage[],
  lang: string,
  translations: Translations,
  dictionary: Partial<DocsStrings> | undefined,
): { ui: string[]; units: { page: string; id: string; text: string }[] } {
  const own = translations[lang] ?? {}
  const ui = (Object.keys(EN_STRINGS) as (keyof DocsStrings)[]).filter((key) => !dictionary?.[key])
  const units = pages.flatMap((page) =>
    page.units
      .map((text) => ({ page: pageFile(page.id), id: unitId(text), text }))
      .filter((u) => !own[u.page]?.[u.id]),
  )
  return { ui, units }
}

/** Whether a language is delivered: English always; another with nothing untranslated. */
export function isDelivered(
  pages: readonly DocsPage[],
  lang: string,
  translations: Translations,
  dictionary: Partial<DocsStrings> | undefined,
): boolean {
  if (lang === 'en') return true
  if (!dictionary) return false
  const missing = untranslated(pages, lang, translations, dictionary)
  return !missing.ui.length && !missing.units.length
}

/**
 * a page's `translate` in a language: the delivered text, English for English. A list of pages
 * shows titles and lines that are units of the other pages, so those files are read too.
 */
export function translator(page: DocsPage, lang: string, translations: Translations) {
  const files = translations[lang] ?? {}
  const own = files[pageFile(page.id)] ?? {}
  return (unit: string) => {
    if (lang === 'en') return unit
    const id = unitId(unit)
    return own[id] ?? Object.values(files).find((file) => file[id])?.[id] ?? unit
  }
}
