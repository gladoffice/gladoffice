// SPDX-License-Identifier: Apache-2.0
import { SvelteMap } from 'svelte/reactivity'
import type { TemplateCatalog } from '../host/catalog-types'

/**
 * Template names the catalogue keeps outside the metadata (one small file per category
 * and language, `TemplateLibrary.loadNames`). Every category a gallery or panel loads
 * fetches its names in the UI language, and again after a language switch; `localized`
 * reads them, so cards show them as soon as they arrive.
 */
// a SvelteMap, not $state: the CLI imports `localized` without compiling runes
const names = new SvelteMap<string, Record<string, string>>()

/** the UI language, as setLang last set it (no import of the runes module: see above) */
let current = 'en'

type LoadNames = NonNullable<TemplateCatalog['loadNames']>

/**
 * each library's loaded categories, and the `<lang>/<category>` names it has fetched, by
 * its `loadNames` (the host's, which every scoped copy of its library shares): one entry
 * per host, holding no library, so a replaced copy (and the templates it closes over) goes
 */
const libraries = new Map<LoadNames, { categories: Set<string>; fetched: Set<string> }>()

/** A template's name in `lang` from the names files, if one has arrived */
export function templateName(id: string, lang: string): string | undefined {
  return names.get(lang)?.[id]
}

function fetchNames(loadNames: LoadNames, lang: string): void {
  const state = libraries.get(loadNames)
  if (!state) return
  for (const category of state.categories) {
    const key = `${lang}/${category}`
    if (state.fetched.has(key)) continue
    state.fetched.add(key)
    loadNames(category, lang)
      .then((loaded) => {
        if (Object.keys(loaded).length) names.set(lang, { ...names.get(lang), ...loaded })
      })
      // without names, cards keep the metadata's; a later load tries again
      .catch(() => state.fetched.delete(key))
  }
}

/** Remember the categories a library loaded and fetch their names in the UI language. */
export function trackCategories(library: TemplateCatalog, categories: string[]): void {
  const loadNames = library.loadNames
  if (!loadNames) return
  let state = libraries.get(loadNames)
  if (!state) libraries.set(loadNames, (state = { categories: new Set(), fetched: new Set() }))
  for (const category of categories) state.categories.add(category)
  fetchNames(loadNames, current)
}

/**
 * how many times the UI language has switched: the search forgets its failed names files
 * at each switch, even one no search saw (catalogSearch.ts)
 */
export const languageSwitches = { count: 0 }

/** After a language switch: the names of every category loaded so far. */
export function fetchNamesFor(lang: string): void {
  if (lang !== current) languageSwitches.count++
  current = lang
  for (const loadNames of libraries.keys()) fetchNames(loadNames, lang)
}
