// SPDX-License-Identifier: Apache-2.0
// A merged cell knows the cells it is made of: the save writes what each held from its own bytes in
// the opened file (docs-source-roundtrip.md, Writer hygiene).
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Command, Transaction } from '@tiptap/pm/state'
import { mergeCells as mergeSelected, selectedRect } from '@tiptap/pm/tables'

/** the paragraphs of the n-th cell of a merged one count from n times this (cellSource) */
export const MERGED_FROM = 1e6

/** the places in the opened file of the cells a cell is made of, '' for one that had none */
export const placesOf = (attrs: Record<string, unknown> | undefined): string[] => [
  (attrs?.cellPlace as string | null | undefined) ?? '',
  ...((attrs?.cellMerged as string[] | null | undefined) ?? []),
]

/** as ProseMirror's merge, which leaves out the content of such a cell */
export const isEmptyCell = ({ childCount, firstChild }: PmNode): boolean =>
  childCount === 1 && !!firstChild?.isTextblock && !firstChild.childCount

/** the cell at `pos` was just merged from `cells`, in their order */
export function nameMerged(tr: Transaction, pos: number, cells: readonly PmNode[]): void {
  const merged = tr.doc.nodeAt(pos)!
  if (merged.attrs.gridGap && cells.some((cell) => !cell.attrs.gridGap))
    tr.setNodeAttribute(pos, 'gridGap', false)
  const places = cells.map(({ attrs }) => placesOf(attrs))
  if (places.slice(1).flat().some(Boolean))
    tr.setNodeAttribute(pos, 'cellMerged', places.flat().slice(1))
  const from = cells.flatMap((cell, i) =>
    isEmptyCell(cell) && !cells.every(isEmptyCell)
      ? []
      : cell.children.map(() => places.slice(0, i).flat().length * MERGED_FROM),
  )
  merged.forEach((child, offset, i) => {
    if (from[i] && child.attrs.cellSource != null)
      tr.setNodeAttribute(pos + 1 + offset, 'cellSource', from[i] + child.attrs.cellSource)
  })
}

/** Merge Cells */
export const mergeCells: Command = (state, dispatch) =>
  mergeSelected(
    state,
    dispatch &&
      ((tr) => {
        const { map, table, tableStart, ...rect } = selectedRect(state)
        const cells = map.cellsInRect(rect)
        nameMerged(
          tr,
          tableStart + cells[0]!,
          cells.map((at) => table.nodeAt(at)!),
        )
        dispatch(tr)
      }),
  )
