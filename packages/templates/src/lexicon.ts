// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
// The template search lexicon in the browser (search/lexicon.<lang>.<n>.json beside the
// template files; dev servers and tests read the package's own): the one query expander over
// its shards, shared by the image library and the other libraries' searches
// (docs/spec/libraries.md, 9, Search in any language; IMAGES.md §12, Searching). The expander
// loads each shard once, on the first query that needs it, and tries a failed one again.
import { lexiconExpander, type Lexicon } from '@gladoffice/artboard/search/expand'
import lexiconShards from './lexicon-shards.json'
import { filesBase } from './pictures'

async function lexiconTable(lang: string, n: number): Promise<Lexicon> {
  const key = `${lang}.${n}`
  if (!import.meta.env.GLADOFFICE_TEMPLATES_URL)
    return (await import('./catalog-bundled')).lexicon(lang, n)
  const response = await fetch(new URL(`search/lexicon.${key}.json`, filesBase()))
  if (!response.ok) throw new Error(`search/lexicon.${key}.json: HTTP ${response.status}`)
  return response.json() as Promise<Lexicon>
}

/** a query's positions over the lexicon shards it needs, with `lang` the interface language */
export const expandQuery = lexiconExpander(lexiconShards as Record<string, number>, lexiconTable)
