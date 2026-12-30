// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { PageNotePiece, PageSlice, PageTablePiece } from '../pagination-types'
import type { ColEntry, Region } from '../pagination-slices/balance'

export type SlicedPage = {
  section: number
  regions: Region[]
  continued?: true
  notes: PageNotePiece[]
  tables: PageTablePiece[]
  hides: number[]
}

/** Flattens the column starts into ranges by page (pages with cols>1 regions get regions attached).
 *  `firstBlock` is the place of the first sliced block among all blocks. */
export function pageOutput(pages: SlicedPage[], flowEnd: number, firstBlock = 0): PageSlice[] {
  const placed = <T extends { block: number }>(pieces: T[]) =>
    firstBlock ? pieces.map((piece) => ({ ...piece, block: piece.block + firstBlock })) : pieces
  const flat: ColEntry[] = []
  for (const p of pages) for (const r of p.regions) for (const e of r.entries) flat.push(e)
  const endOf = new Map<ColEntry, number>()
  flat.forEach((e, i) => endOf.set(e, i + 1 < flat.length ? flat[i + 1].y : flowEnd))

  return pages.map((p) => {
    const entries = p.regions.flatMap((r) => r.entries)
    const first = entries[0]
    const multiCol = p.regions.length > 1 || p.regions.some((r) => r.cols > 1)
    const last = p.regions[p.regions.length - 1]
    const lastExtent = Math.min(
      last.height,
      Math.max(...last.entries.map((e) => endOf.get(e)! - e.y + (e.repeatHeader?.height ?? 0)), 0),
    )
    return {
      start: first.y,
      end: endOf.get(entries[entries.length - 1])!,
      section: p.section,
      ...(p.continued ? { continuedSection: true } : {}),
      ...(p.notes.length ? { notes: placed(p.notes) } : {}),
      ...(p.tables.length ? { tables: placed(p.tables) } : {}),
      ...(p.hides.length ? { hides: p.hides.map((block) => block + firstBlock) } : {}),
      ...(first.repeatHeader ? { repeatHeader: first.repeatHeader } : {}),
      ...(multiCol
        ? {
            regions: p.regions.map((r) => ({
              top: r.top,
              height: r.height,
              section: r.section,
              columns: r.entries.map((e) => ({
                start: e.y,
                end: endOf.get(e)!,
                ...(e.repeatHeader ? { repeatHeader: e.repeatHeader } : {}),
              })),
            })),
            physHeight: last.top + lastExtent,
          }
        : {}),
    }
  })
}
