import {
  buildTemplateSearch,
  buildTemplateSearchAsync,
  type TemplateSearch,
} from '@artboard/editor'
import { TEMPLATE_INDEX, loadSearchResources } from '@artboard/templates'

// one multilingual engine per page load, built when the heavy search data arrives
let engine: Promise<TemplateSearch> | null = null
let basic: TemplateSearch | null = null

export function getCatalogSearch(): Promise<TemplateSearch> {
  engine ??= loadSearchResources()
    .then((r) => buildTemplateSearchAsync(TEMPLATE_INDEX, r))
    .catch((err) => {
      // offline, or a redeploy removed the hashed chunk: answer from the eager index
      // now and try the full data again on the next search
      console.warn('[artboard] multilingual search data unavailable:', err)
      engine = null
      basic ??= buildTemplateSearch(TEMPLATE_INDEX)
      return basic
    })
  return engine
}

/** Warm the search engine while the visitor is idle (e.g. once they focus a search box) */
export function prefetchCatalogSearch() {
  const go = () => void getCatalogSearch()
  if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 4000 })
  else setTimeout(go, 1500)
}
