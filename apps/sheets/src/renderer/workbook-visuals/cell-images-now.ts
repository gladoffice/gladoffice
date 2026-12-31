// SPDX-License-Identifier: Apache-2.0
// Where the pictures in cells stand now (docs/spec/editors/spreadsheet.md, Saved copies of cells).
import { cellMover } from '@gladoffice/xlsx-gateway/glad/move-references'
import { bulkConstantFillValueAt, resolveDuplicateSource } from '../edit-journal'
import { movesNow, nameNow } from '../moved-file-state'
import type { LazyWorkbookState } from '../univer-state'

export interface CellImageNow {
  readonly id: string
  readonly row: number
  readonly column: number
  /** of one placed in this session */
  readonly url?: string
}

/** The pictures placed in this session, and the file's that cells of the sheet show after every move, those of copied sheets
 *  included; none under a new value. */
export function cellImagesNow(state: LazyWorkbookState, sheetId: string): CellImageNow[] {
  const { editJournal: journal, file } = state
  // the walk starts from the names of now
  const moves = movesNow(state).flatMap(({ move }) => (move.kind === 'rename' ? [] : [move]))
  const home = nameNow(state, sheetId)
  const placed = journal.placedInCell
    ? [...(journal.cells.get(sheetId)?.values() ?? [])].flatMap(({ row, column, picture }) =>
        picture ? [{ id: `placed-${row}-${column}`, row, column, url: picture }] : [],
      )
    : []
  const ofFile = [...file.sheets.map(({ id }) => id), ...journal.sheets.added.keys()].flatMap(
    (from) => {
      const origin = resolveDuplicateSource(journal, from)
      const images = file.sheets.find(({ id }) => id === origin)?.cellImages ?? []
      return images.flatMap((image) => {
        let at: ReturnType<ReturnType<typeof cellMover>> = { ...image, sheet: nameNow(state, from) }
        for (const move of moves) at &&= cellMover(at.sheet, move)(at.row, at.column)
        if (at?.sheet !== home) return []
        const { row, column } = at
        const isWritten =
          journal.cells.get(sheetId)?.get(`${row}:${column}`)?.hasValue ||
          bulkConstantFillValueAt(journal, sheetId, row, column).found
        return isWritten ? [] : [{ id: image.id, row, column }]
      })
    },
  )
  return [...placed, ...ofFile]
}
