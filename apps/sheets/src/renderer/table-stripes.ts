// SPDX-License-Identifier: Apache-2.0
// A table's stripes are drawn as the style of its cells, which a sort takes along; in Excel they
// belong to the rows (docs/spec/editors/spreadsheet.md, Moved references).
import {
  CommandType,
  IUniverInstanceService,
  Rectangle,
  type IRange,
  type IMutation,
  type IMutationInfo,
  type Workbook,
} from '@univerjs/core'
import type { Move } from '@gladoffice/xlsx-gateway/glad/move-references'
import { resolveDuplicateSource } from './edit-journal'
import { inverseOf } from './edit-journal-moves'
import { painted, withoutBands } from './edit-journal-styles'
import { tablesOn } from './table-references'
import type { LazyWorkbookState } from './univer-state'
import { hiddenRowsInfo } from './univer-sync/row-properties'
import { applyTableBanding } from './univer-sync/table-pivot-styling'

type Place = { readonly unitId: string; readonly subUnitId: string }
export { ID as RESTRIPE }
const ID = 'gladoffice.mutation.restripe-table'

export const restripe = (at: Place, move: Move | undefined): IMutationInfo[] =>
  move?.kind === 'sort' ? [{ id: ID, params: { ...at, move } }] : []

// Sort paints the source cells before they move. New rows need their destination cells in place.
export function restripeRows(at: Place, moves: readonly Move[], undo = false): IMutationInfo[] {
  const move = moves.at(-1)!
  if ((move.kind !== 'insert' && move.kind !== 'delete') || move.axis !== 'row') return []
  return [
    { id: ID, params: { ...at, move: undo ? inverseOf(move) : move, split: moves.length > 1 } },
  ]
}

export const restripeMutation = (stateRef: {
  readonly current: LazyWorkbookState | null
}): IMutation<
  Place & {
    readonly move:
      | Extract<Move, { kind: 'sort' | 'insert' | 'delete' }>
      | { kind: 'edge'; area: IRange; undo: boolean }
    split?: boolean
  }
> => ({
  id: ID,
  type: CommandType.MUTATION,
  handler: (accessor, { unitId, subUnitId, move, split }) => {
    const book = accessor.get(IUniverInstanceService).getUnit<Workbook>(unitId)
    const sheet = book?.getSheetBySheetId(subUnitId)
    const state = stateRef.current
    if (!sheet || !state) return true
    // Windowed sheets reload the viewport through the journal after each structural edit.
    if (move.kind !== 'sort' && !state.flags.preloadComplete && !state.flags.preloadRunning)
      return true
    const styles = book!.getStyles()
    const now = new Map(tablesOn(state, subUnitId).map((table) => [table.name, table.area]))
    const source = resolveDuplicateSource(state.editJournal, subUnitId)
    for (const table of state.file.sheets.find(({ id }) => id === source)?.tables ?? []) {
      const range = now.get(table.name ?? '')
      if (!range) continue
      let area: typeof range
      if (move.kind === 'sort' || move.kind === 'edge') {
        const overlap = Rectangle.getIntersects(move.area, range)
        if (!overlap) continue
        area = overlap
      } else {
        const startRow = move.at
        if (!table.showRowStripes || startRow <= range.startRow) continue
        let endRow = range.endRow - (table.totalsRowCount ?? 0)
        if (!split && move.count % 2 === 0 && !table.filterActive)
          endRow = Math.min(endRow, startRow + (move.kind === 'insert' ? move.count : 0) - 1)
        if (startRow > endRow) continue
        area = { ...range, startRow, endRow }
      }
      const { startRow, endRow, startColumn, endColumn } = area
      const from = Array.from({ length: endRow - startRow + 1 }, (_, i) =>
        move.kind === 'sort' ? move.rows[startRow + i - move.area.startRow]! : startRow + i,
      )
      // In a fully loaded sheet, thousands of cells share the same style. Paint each
      // once per column and band. Filtered rows can have a different visible parity.
      type Sample = { s: object; own: object; id?: string }
      const samples = new Map<string, Sample>()
      const shown: Sample[][] = []
      const cells = from.map((row, i) =>
        Array.from({ length: endColumn - startColumn + 1 }, (_, at) => {
          const cell = sheet.getCellRaw(row, startColumn + at)
          const key =
            move.kind !== 'sort' &&
            move.kind !== 'edge' &&
            !table.filterActive &&
            startRow + i !== range.endRow &&
            typeof cell?.s !== 'object'
              ? `${at}:${i % 2}:${cell?.s}`
              : undefined
          const known = key && samples.get(key)
          if (known) return known
          const own = withoutBands({ ...styles.getStyleByCell(cell) })
          const sample: Sample = { s: own, own }
          if (key) samples.set(key, sample)
          ;(shown[i] ??= [])[at] = sample
          return sample
        }),
      )
      if (move.kind !== 'edge' || !move.undo)
        applyTableBanding(shown, area, [{ ...table, range }], hiddenRowsInfo(state, subUnitId))
      cells.forEach((line, at) =>
        line.forEach((sample, column) => {
          const place = [from[at]!, startColumn + column] as const
          const cell = sheet.getCellRaw(...place)
          const s = (sample.id ??= styles.setValue(painted(sample.s, sample.own))!)
          if (cell?.s !== s) sheet.getCellMatrix().setValue(...place, { ...cell, s })
        }),
      )
    }
    return true
  },
})
