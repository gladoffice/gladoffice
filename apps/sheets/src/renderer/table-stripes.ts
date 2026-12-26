// SPDX-License-Identifier: Apache-2.0
// A table's stripes are drawn as the style of its cells, which a sort takes along; in Excel they
// belong to the rows (docs/spec/editors/spreadsheet.md, Moved references).
import {
  CommandType,
  IUniverInstanceService,
  Rectangle,
  type IMutation,
  type IMutationInfo,
  type Workbook,
} from '@univerjs/core'
import type { Move } from '@gladoffice/xlsx-gateway/glad/move-references'
import { resolveDuplicateSource } from './edit-journal'
import { painted, withoutBands } from './edit-journal-styles'
import { tablesOn } from './table-references'
import type { LazyWorkbookState } from './univer-state'
import { hiddenRowsInfo } from './univer-sync/row-properties'
import { applyTableBanding } from './univer-sync/table-pivot-styling'

type Place = { readonly unitId: string; readonly subUnitId: string }
const ID = 'gladoffice.mutation.restripe-table'

export const restripe = (at: Place, move: Move | undefined): IMutationInfo[] =>
  move?.kind === 'sort' ? [{ id: ID, params: { ...at, move } }] : []

/** Comes before the rows change places, so that Univer draws them anew with their last look. */
export const restripeMutation = (stateRef: {
  readonly current: LazyWorkbookState | null
}): IMutation<Place & { readonly move: Extract<Move, { kind: 'sort' }> }> => ({
  id: ID,
  type: CommandType.MUTATION,
  handler: (accessor, { unitId, subUnitId, move: { area, rows } }) => {
    const book = accessor.get(IUniverInstanceService).getUnit<Workbook>(unitId)
    const sheet = book?.getSheetBySheetId(subUnitId)
    const state = stateRef.current
    if (!sheet || !state) return true
    const styles = book!.getStyles()
    const now = new Map(tablesOn(state, subUnitId).map((table) => [table.name, table.area]))
    const source = resolveDuplicateSource(state.editJournal, subUnitId)
    for (const table of state.file.sheets.find(({ id }) => id === source)?.tables ?? []) {
      const range = now.get(table.name ?? '')
      const sorted = range && Rectangle.getIntersects(area, range)
      if (!sorted) continue
      const { startRow, endRow, startColumn, endColumn } = sorted
      const from = rows.slice(startRow - area.startRow, endRow - area.startRow + 1)
      const own = from.map((row) =>
        Array.from({ length: endColumn - startColumn + 1 }, (_, at) => {
          const style = styles.getStyleByCell(sheet.getCellRaw(row, startColumn + at))
          return { s: withoutBands({ ...style }) }
        }),
      )
      const shown = own.map((cells) => cells.map((cell) => ({ ...cell })))
      applyTableBanding(shown, sorted, [{ ...table, range }], hiddenRowsInfo(state, subUnitId))
      shown.forEach((cells, at) =>
        cells.forEach(({ s }, column) => {
          const place = [from[at]!, startColumn + column] as const
          const style = styles.setValue(painted(s, own[at]![column]!.s))!
          sheet.getCellMatrix().setValue(...place, { ...sheet.getCellRaw(...place), s: style })
        }),
      )
    }
    return true
  },
})
