// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { TemplateLibrary } from '../components/config'
import {
  buildTemplateSearch,
  buildTemplateSearchAsync,
  type TemplateSearch,
} from '../search/templateSearch'

// one multilingual engine per library, built when the heavy search data arrives
const engines = new WeakMap<TemplateLibrary, Promise<TemplateSearch>>()
const basics = new WeakMap<TemplateLibrary, TemplateSearch>()

/** The basic search engine of the eager index: answers at once, in the catalog's languages. */
export function basicSearch(library: TemplateLibrary): TemplateSearch {
  let basic = basics.get(library)
  if (!basic) basics.set(library, (basic = buildTemplateSearch(library.index)))
  return basic
}

/** The catalog search engine: multilingual once its data has loaded, basic before that. */
export function getCatalogSearch(library: TemplateLibrary): Promise<TemplateSearch> {
  let engine = engines.get(library)
  if (engine) return engine
  const load = library.loadSearchResources
  if (!load) return Promise.resolve(basicSearch(library))
  engine = load()
    .then((r) => buildTemplateSearchAsync(library.index, r))
    .catch((err) => {
      // offline, or a redeploy removed the hashed chunk: answer from the eager index
      // now and try the full data again on the next search
      console.warn('[artboard] multilingual search data unavailable:', err)
      engines.delete(library)
      return basicSearch(library)
    })
  engines.set(library, engine)
  return engine
}

/** Warm the search engine while the user is idle (e.g. once they focus a search box) */
export function prefetchCatalogSearch(library: TemplateLibrary) {
  const go = () => void getCatalogSearch(library)
  if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 4000 })
  else setTimeout(go, 1500)
}
