// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { PageNotePiece, PageSlice, PageTablePiece } from '../pagination-types'
import type { ColEntry, Region } from '../pagination-slices/balance'

/** a part of a floating table as it stands in a column, `y` px down the page */
export type TablePortion = PageTablePiece & {
  entry: ColEntry
  /** it stands elsewhere than in the flow, or is not the first: a page does not begin with it */
  apart?: boolean
}

export type SlicedPage = {
  section: number
  regions: Region[]
  continued?: true
  notes: PageNotePiece[]
  portions: TablePortion[]
  hides: number[]
}

/** Flattens the column starts into ranges by page (pages with cols>1 regions get regions attached).
 *  `firstBlock` is the place of the first sliced block among all blocks. */
export function pageOutput(pages: SlicedPage[], flowEnd: number, firstBlock = 0): PageSlice[] {
  const placed = (pieces: PageNotePiece[]) =>
    firstBlock ? pieces.map((piece) => ({ ...piece, block: piece.block + firstBlock })) : pieces
  const flat: ColEntry[] = []
  for (const p of pages) for (const r of p.regions) for (const e of r.entries) flat.push(e)
  const endOf = new Map<ColEntry, number>()
  flat.forEach((e, i) => endOf.set(e, i + 1 < flat.length ? flat[i + 1].y : flowEnd))

  /** the parts of floating tables apart from the text, `top` px down the page */
  const pieces = (portions: TablePortion[], top = 0) =>
    portions.length
      ? {
          tables: portions.map(({ block, from, to, y, repeatHeader }) => ({
            block: block + firstBlock,
            from,
            to,
            y: y - top,
            ...(repeatHeader ? { repeatHeader } : {}),
          })),
        }
      : {}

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
      ...(multiCol ? {} : pieces(p.portions)),
      ...(p.hides.length ? { hides: p.hides.map((block) => block + firstBlock) } : {}),
      ...(first.repeatHeader ? { repeatHeader: first.repeatHeader } : {}),
      ...(!multiCol && first.endnotesY !== undefined ? { endnotesY: first.endnotesY } : {}),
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
                ...(e.endnotesY === undefined ? {} : { endnotesY: e.endnotesY }),
                ...pieces(
                  p.portions.filter(({ entry }) => entry === e),
                  r.top,
                ),
              })),
            })),
            physHeight: last.top + lastExtent,
          }
        : {}),
    }
  })
}
