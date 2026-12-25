// SPDX-License-Identifier: Apache-2.0
// Where the pictures in cells stand now (docs/spec/editors/spreadsheet.md, Saved copies of cells).
import { cellMover } from '@gladoffice/xlsx-gateway/glad/move-references'
import { bulkConstantFillValueAt } from '../edit-journal'
import { movesNow, nameNow } from '../moved-file-state'
import type { LazyWorkbookState } from '../univer-state'

/** The file's pictures that cells of the sheet show after every move; none under a new value. */
export function cellImagesNow(state: LazyWorkbookState, sheetId: string) {
  const { editJournal: journal, file } = state
  const moves = movesNow(state).map(({ move }) => move)
  const home = nameNow(state, sheetId)
  return file.sheets.flatMap(({ name, cellImages }) =>
    cellImages.flatMap((image) => {
      let at: ReturnType<ReturnType<typeof cellMover>> = { ...image, sheet: name }
      for (const move of moves) at &&= cellMover(at.sheet, move)(at.row, at.column)
      if (at?.sheet !== home) return []
      const { row, column } = at
      const isWritten =
        journal.cells.get(sheetId)?.get(`${row}:${column}`)?.hasValue ||
        bulkConstantFillValueAt(journal, sheetId, row, column).found
      return isWritten ? [] : [{ id: image.id, row, column }]
    }),
  )
}
