// SPDX-License-Identifier: Apache-2.0
// The footnotes marked in a block, as the slicer places them (docs/spec/docs-page-pieces.md, Notes)
import type { BlockBox, LineBox, TableRowBox } from '../pagination-types'

/** A footnote waiting for its place at the foot of a page. */
export interface Note {
  /** index of the block that marks it */
  block: number
  /** which of the block's marks; undefined = all of them, their places unknown */
  mark?: number
  /** px down its block */
  offset: number
  /** what is left of it */
  height: number
  /** px of it that stand on earlier pages */
  fromPx?: number
  /** whether it was marked on an earlier page */
  onward?: true
  /** where it may be cut; a note without is placed whole */
  lineEndsPx?: number[]
}

export const heightOf = (parts: { height: number }[] = []) =>
  parts.reduce((sum, { height }) => sum + height, 0)

/** The room a line needs at the foot of the page to stay: only its last note may go on. */
export function leastOf(notes?: Note[]): number {
  const last = notes?.at(-1)
  return last ? heightOf(notes) - last.height + (last.lineEndsPx?.[0] ?? last.height) : 0
}

/** Every footnote of a block, in the order of the marks. */
export function blockNotes(block: BlockBox, index: number): Note[] {
  const height = block.footnoteExtraPx ?? 0
  if (height <= 0) return []
  return (
    block.noteBands?.map((band, i) => ({ mark: i, ...band, block: index })) ?? [
      { block: index, offset: Infinity, height },
    ]
  )
}

/** The notes by the line that marks them. */
export function lineNotes(notes: Note[], lines: LineBox[]): (Note[] | undefined)[] {
  const byLine: (Note[] | undefined)[] = []
  for (const note of notes) {
    const next = lines.findIndex((line, i) => i > 0 && note.offset < line.offsetInBlock)
    ;(byLine[(next < 0 ? lines.length : next) - 1] ??= []).push(note)
  }
  return byLine
}

/** A footnote of a table row: how far down the row its mark stands, and in which cell's line. */
export type RowNote = Note & { y: number; cell?: number; line?: number }

/** A row's height without what an earlier pass added to it for its cut. */
export const ownHeight = ({ height, splitExtra = 0 }: TableRowBox) => height - splitExtra

/** The notes by the row whose lines mark them. Those of unknown places come with the last row. */
export function rowNotes(block: BlockBox, index: number, rows: TableRowBox[]): RowNote[][] {
  const byRow: RowNote[][] = rows.map(() => [])
  for (const note of blockNotes(block, index)) {
    let ri = 0
    let top = 0
    while (ri + 1 < rows.length && note.offset >= top + rows[ri].height) top += rows[ri++].height
    while (ri > 0 && rows[ri].vMergeContinue) top -= rows[--ri].height
    const y = note.offset - top
    const at = block.noteBands?.[note.mark ?? 0]?.at
    // a mark further down a merged cell stands beside a later row, in none of its own cells
    const own = at?.row === ri ? rows[ri].cells?.[at.cell] : undefined
    const line = own?.lines.findIndex(([, bottom]) => bottom > y - own.alignDy + 0.5) ?? -1
    byRow[ri].push({ ...note, y, ...(line >= 0 ? { cell: at!.cell, line } : {}) })
  }
  return byRow
}
