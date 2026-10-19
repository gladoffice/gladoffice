// SPDX-License-Identifier: Apache-2.0
import type { TemplateCatalog } from '../components/config'
import { trackCategories } from '../i18n/template-names'
import {
  buildTemplateSearchAsync,
  type SearchResources,
  type TemplateSearch,
} from '../search/templateSearch'

export function catalogCategories(library: TemplateCatalog): string[] {
  return library.categories ?? [...new Set(library.index.map((m) => m.category))]
}

/** Load only the requested scope; All is an explicit request for every category. */
export async function loadCatalog(
  library: TemplateCatalog,
  categories = catalogCategories(library),
) {
  const metas = (
    await Promise.all(categories.map((category) => library.loadCategory(category)))
  ).flat()
  trackCategories(library, categories)
  const byId = new Map(metas.map((meta) => [meta.id, meta]))
  return library.index.flatMap(({ id }) => (byId.has(id) ? [byId.get(id)!] : []))
}

const engines = new WeakMap<TemplateCatalog, Map<string, Promise<TemplateSearch>>>()

export function getCatalogSearch(
  library: TemplateCatalog,
  categories = catalogCategories(library),
): Promise<TemplateSearch> {
  let scopes = engines.get(library)
  if (!scopes) engines.set(library, (scopes = new Map()))
  const key = [...categories].sort().join(',')
  let engine = scopes.get(key)
  if (!engine) {
    engine = Promise.all([
      loadCatalog(library, categories),
      Promise.all(
        categories.map(
          (category) => library.loadSearchResources?.(category) ?? ({} as SearchResources),
        ),
      ),
    ]).then(([index, parts]) => {
      const resources: SearchResources = { extras: {}, lexicon: {}, categoryTerms: {} }
      // categories usually share one lexicon and one synonym table: copy each once
      const copied = new Set<object>()
      const merge = (into: object, from: object | undefined) => {
        if (from && !copied.has(from)) Object.assign(into, from)
        if (from) copied.add(from)
      }
      for (const part of parts) {
        Object.assign(resources.extras!, part.extras)
        merge(resources.lexicon!, part.lexicon)
        merge(resources.categoryTerms!, part.categoryTerms)
      }
      return buildTemplateSearchAsync(index, resources)
    })
    scopes.set(key, engine)
    void engine.catch(() => scopes!.delete(key))
  }
  return engine
}
