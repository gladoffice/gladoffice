// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
// Loaded template content, shared by every card and tile (the gallery and the editor's panel).
import type { Template, TemplateMeta } from '../types'

const templateCache = new Map<string, Template>()
const pendingLoads = new Map<string, Promise<Template>>()

/**
 * The language a template's text loads in for a UI language: that language when the
 * template has a translation for it (docs/spec/template-semantics.md, Translations),
 * else its own ('').
 */
export const templateLang = (meta: Pick<TemplateMeta, 'tr'>, lang: string): string =>
  meta.tr?.includes(lang) ? lang : ''

const cacheKey = (id: string, lang: string) => `${lang}:${id}`

export const cachedTemplate = (id: string, lang = '') =>
  templateCache.get(cacheKey(id, lang)) ?? null

/** forget every language of a template whose content changed (a My templates file opened again) */
export function forgetTemplate(id: string): void {
  for (const key of [...templateCache.keys()]) if (key.endsWith(`:${id}`)) templateCache.delete(key)
}

/**
 * A template's content in `lang` (from `templateLang`), loaded once however many cards
 * ask for it at the same time. A translation that did not load (the loader leaves the
 * template in its own language) fails, and is never kept as that language: asked again,
 * it loads again.
 */
export function fetchTemplate(
  id: string,
  lang: string,
  load: (id: string, lang?: string) => Promise<Template>,
): Promise<Template> {
  const key = cacheKey(id, lang)
  const cached = templateCache.get(key)
  if (cached) return Promise.resolve(cached)
  let pending = pendingLoads.get(key)
  if (!pending) {
    pending = (lang ? load(id, lang) : load(id))
      .then((tpl) => {
        // cached as `lang` only when the loader says it is; a template that says no language
        // is in English, as the shipped templates are
        if (lang && (tpl.lang ?? 'en') !== lang)
          throw new Error(`the ${lang} text of ${id} did not load`)
        templateCache.set(key, tpl)
        return tpl
      })
      .finally(() => pendingLoads.delete(key))
    pendingLoads.set(key, pending)
  }
  return pending
}
