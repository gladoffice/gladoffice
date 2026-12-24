// SPDX-License-Identifier: Apache-2.0
// What is pasted from outside GladOffice is read as if it were typed (docs/spec/editors/
// spreadsheet.md, Region formats, Typed values and CSV files): Univer reads pasted text as en-US.
// Cells copied inside the app keep their values. Loaded before the first paste (region-typing.ts).
import {
  CellValueType,
  IUniverInstanceService,
  ObjectMatrix,
  getNumfmtParseValueFilter,
  isTextFormat,
  type ICellData,
  type Workbook,
} from '@univerjs/core'
import { SetRangeValuesMutation, SetRangeValuesUndoMutationFactory } from '@univerjs/sheets'
import {
  ISheetClipboardService,
  PREDEFINED_HOOK_NAME_PASTE,
  type ICellDataWithSpanInfo,
  type ISheetDiscreteRangeLocation,
} from '@univerjs/sheets-ui'
import { regionFormats } from '@gladoffice/sheets-core/region-formats'
import { regionTypedCell } from './region-typing'
import type { UniverRuntime } from './univer-state'

/** the pastes that write values; the others copy formats or widths only */
const WRITES_VALUES: ReadonlySet<string> = new Set([
  PREDEFINED_HOOK_NAME_PASTE.DEFAULT_PASTE,
  PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_VALUE,
  PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_BESIDES_BORDER,
])

/** The pasted cell as the Region reads it; null where Univer's own reading is right. */
function readCell(
  cell: ICellData,
  pattern: string | undefined,
  date1904: boolean,
): ICellData | null {
  const read = regionTypedCell(cell, pattern, date1904)
  if (!read || read === cell) return null
  if (read.t === CellValueType.NUMBER) return read
  const text = (cell.p?.body?.dataStream ?? String(cell.v)).trim()
  return getNumfmtParseValueFilter(text) ? { v: text, t: CellValueType.FORCE_STRING } : null
}

export function installRegionPaste(runtime: UniverRuntime, date1904: () => boolean): void {
  const injector = runtime.univer.__getInjector()
  const clipboard = injector.get(ISheetClipboardService)

  // Excel's HTML names each cell's number format, and Univer then reads the text as en-US
  const converter = (
    clipboard as unknown as { _htmlToUSM: { _getMsoNumfmtForNode(node: Element): string } }
  )._htmlToUSM
  const formatOf = converter._getMsoNumfmtForNode
  converter._getMsoNumfmtForNode = function (node) {
    return regionFormats().locale === 'en-US' ? formatOf.call(this, node) : ''
  }

  const patternAt = (
    { unitId, subUnitId }: ISheetDiscreteRangeLocation,
    row: number,
    col: number,
  ) =>
    injector
      .get(IUniverInstanceService)
      .getUnit<Workbook>(unitId)
      ?.getSheetBySheetId(subUnitId)
      ?.getCellStyle(row, col)?.n?.pattern
  const write = (
    { unitId, subUnitId }: ISheetDiscreteRangeLocation,
    cells: ObjectMatrix<ICellData>,
  ) => {
    const params = { unitId, subUnitId, cellValue: cells.getMatrix() }
    const undo = injector.invoke(SetRangeValuesUndoMutationFactory, params)
    // only a write of a style may put one back: Univer merges a paste's undos cell by cell
    cells.forValue((row, col, cell) => {
      if (!cell.s) delete undo.cellValue?.[row]?.[col]?.s
    })
    return {
      redos: [{ id: SetRangeValuesMutation.id, params }],
      undos: [{ id: SetRangeValuesMutation.id, params: undo }],
    }
  }

  // Univer's hooks run between ours: the first takes the cells the Region reads out of the data
  // (their format stays in it), the last puts them back for the paste options and writes them
  let read: { row: number; col: number; pasted: ICellDataWithSpanInfo; cell: ICellData }[] = []
  clipboard.addClipboardHook({
    id: 'gladoffice-region-paste-read',
    priority: -1,
    onPasteCells(from, to, data, { pasteType }) {
      read = []
      const none = { redos: [], undos: [] }
      if (from || !WRITES_VALUES.has(pasteType)) return none
      const valuesOnly = pasteType === PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_VALUE
      data.forValue((row, col, pasted) => {
        const own = patternAt(to, to.range.rows[row]!, to.range.cols[col]!)
        const cell = pasted && !isTextFormat(own) && readCell(pasted, undefined, date1904())
        if (!cell) return
        const { s, ...value } = cell
        // Paste Values keeps the target's own format
        read.push({ row, col, pasted, cell: valuesOnly && s && !own ? cell : value })
        const style = { ...(pasted.s as object), ...(s as object) }
        data.setValue(row, col, { ...pasted, v: undefined, p: undefined, s: style })
      })
      return none
    },
  })
  clipboard.addClipboardHook({
    id: 'gladoffice-region-paste-write',
    // after sheets-formula-ui's (10), which writes the pasted text over a formula
    priority: 11,
    onPasteCells(_from, to, data) {
      const cells = new ObjectMatrix<ICellData>()
      for (const { row, col, pasted, cell } of read.splice(0)) {
        data.setValue(row, col, pasted)
        cells.setValue(to.range.rows[row]!, to.range.cols[col]!, cell)
      }
      return cells.getSizeOf() ? write(to, cells) : { redos: [], undos: [] }
    },
    onPastePlainText(to, text) {
      const row = to.range.rows[0]!
      const col = to.range.cols[0]!
      const pattern = patternAt(to, row, col)
      const cell = readCell({ v: text }, pattern, date1904())
      const cells = new ObjectMatrix<ICellData>()
      if (!cell) return { redos: [], undos: [] }
      // Univer's own write came first, with the format en-US reads in the text
      const format = (cell.s as { n?: object } | undefined)?.n ?? (pattern ? { pattern } : null)
      cells.setValue(row, col, { ...cell, s: { n: format as { pattern: string } | null } })
      return write(to, cells)
    },
  })
}
