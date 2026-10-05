import { useEffect, useState } from 'react'
import { buildTemplateSearchAsync, type TemplateSearch } from 'artboard'
import { TEMPLATE_INDEX, loadSearchResources } from '@artboard/templates'

// one multilingual engine per page load, built when the heavy search data arrives
let engine: Promise<TemplateSearch> | null = null
let ready: TemplateSearch | null = null

export function getCatalogSearch(): Promise<TemplateSearch> {
  engine ??= loadSearchResources()
    .then((r) => buildTemplateSearchAsync(TEMPLATE_INDEX, r))
    .then((built) => {
      ready = built
      return built
    })
  return engine
}

/** Warm the search engine while the visitor is idle (home page) */
export function prefetchCatalogSearch() {
  const go = () => void getCatalogSearch()
  if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 4000 })
  else setTimeout(go, 1500)
}

export function useCatalogSearch(): TemplateSearch | null {
  const [s, setS] = useState<TemplateSearch | null>(ready)
  useEffect(() => {
    if (s) return
    let alive = true
    getCatalogSearch().then((x) => {
      if (alive) setS(x)
    })
    return () => {
      alive = false
    }
  }, [s])
  return s
}
