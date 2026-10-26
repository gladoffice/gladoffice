// SPDX-License-Identifier: Apache-2.0
import type { LibraryCatalog, LibraryNames, LibraryPiece } from './catalog'

export const LIBRARY_SORTS = ['default', 'popularity', 'name', 'author', 'length', 'tempo'] as const
export type LibrarySort = (typeof LIBRARY_SORTS)[number]

/** Sort filtered/search results before pagination; Default keeps their relevance order. */
export function sortPieces(
  catalog: LibraryCatalog,
  pieces: LibraryPiece[],
  sort: LibrarySort,
  lang: string,
  names?: LibraryNames['pieces'] | null,
): LibraryPiece[] {
  if (sort === 'default') return pieces
  const order = new Map(catalog.pieces.map((piece, i) => [piece.id, i]))
  const collator = new Intl.Collator(lang)
  const compare = (a: LibraryPiece, b: LibraryPiece): number => {
    switch (sort) {
      case 'popularity':
        return (b.popularity ?? 0) - (a.popularity ?? 0)
      case 'name':
        return collator.compare(names?.[a.id]?.[0] ?? a.name, names?.[b.id]?.[0] ?? b.name)
      case 'author':
        return collator.compare(catalog.authors[a.author]!, catalog.authors[b.author]!)
      case 'length':
        return a.seconds - b.seconds
      case 'tempo':
        return a.bpm - b.bpm
    }
  }
  return [...pieces].sort((a, b) => compare(a, b) || order.get(a.id)! - order.get(b.id)!)
}
