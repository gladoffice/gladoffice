// SPDX-License-Identifier: Apache-2.0
// The command searches drawn in this document (docs/spec/command-search.md, The assistant asks
// where): `QuickAccess` registers its provider here, so the assistant's entry finds the index
// of the editor in a given root. Part of the quick-access code: a few lines, no search code.
import type { CommandSearchProvider } from './types'

export interface RegisteredSearch {
  /** the quick-access group that draws the Search commands button */
  group: Element
  provider: CommandSearchProvider
  /** the interface language, read when asked */
  lang(): string
}

const registered = new Set<RegisteredSearch>()

/** Registers a quick access's search; the returned function takes it out again. */
export function registerCommandSearch(entry: RegisteredSearch): () => void {
  registered.add(entry)
  return () => registered.delete(entry)
}

/** The search of the quick access drawn inside `root`, if any. */
export function commandSearchIn(root: Node): RegisteredSearch | undefined {
  for (const entry of registered)
    if (entry.group.isConnected && root.contains(entry.group)) return entry
  return undefined
}
