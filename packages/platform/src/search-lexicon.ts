// SPDX-License-Identifier: Apache-2.0
// Search in any language (docs/spec/libraries.md, 9): the web shell provides the template
// search lexicon once at startup, and a library's view asks for the English concepts of its
// query on its first search. Imports nothing; the lexicon and its shards load on first use.

/** a query's positions: per position its typed words and the English concepts they stand for */
export type QueryPositions = readonly (readonly string[])[]

/** what the lexicon module gives (`@gladoffice/templates/lexicon`) */
export interface SearchLexicon {
  expandQuery(query: string, lang: string): Promise<readonly { concepts: readonly string[] }[]>
}

let provider: (() => Promise<SearchLexicon>) | undefined
let provided = () => {}
/** settles once the host provides the lexicon (the web shell, after its first paint) */
const ready = new Promise<void>((resolve) => (provided = resolve))

/** The lexicon every library search uses: a literal `import()`, called on the first search. */
export function provideSearchLexicon(load: () => Promise<SearchLexicon>): void {
  provider = load
  provided()
}

/**
 * The positions of `query` over the lexicon its words need, with `lang` the interface
 * language; none for a query without words, without a provider or when a load fails.
 */
export async function queryPositions(query: string, lang: string): Promise<QueryPositions> {
  if (!provider || !query.trim()) return []
  try {
    const { expandQuery } = await provider()
    return (await expandQuery(query, lang)).map((position) => position.concepts)
  } catch {
    return []
  }
}

/**
 * Calls `set` with the positions of `query` unless the returned function runs first (a
 * Svelte effect's cleanup, as the query changes); nothing for a query without words. A query
 * typed before the host provides the lexicon waits for it.
 */
export function watchQueryPositions(
  query: string,
  lang: string,
  set: (found: { query: string; positions: QueryPositions }) => void,
): () => void {
  let alive = !!query.trim()
  if (alive)
    void ready
      .then(() => (alive ? queryPositions(query, lang) : []))
      .then((positions) => {
        if (alive) set({ query, positions })
      })
  return () => {
    alive = false
  }
}
