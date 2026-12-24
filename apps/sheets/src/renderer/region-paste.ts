// SPDX-License-Identifier: Apache-2.0
// What is pasted from outside GladOffice is read as if it were typed (docs/spec/editors/
// spreadsheet.md, Region formats, Typed values and CSV files): Univer reads pasted text as en-US.
// Cells copied inside the app keep their values. Loaded before the first paste (region-typing.ts).
import {
  CellValueType,
  DEFAULT_STYLES,
  IUniverInstanceService,
  ObjectMatrix,
  getNumfmtParseValueFilter,
  isTextFormat,
  type ICellData,
  type IStyleData,
  type Workbook,
} from '@univerjs/core'
import { DEFAULT_PADDING_DATA } from '@univerjs/engine-render'
import { SetRangeValuesMutation, SetRangeValuesUndoMutationFactory } from '@univerjs/sheets'
import {
  ISheetClipboardService,
  PREDEFINED_HOOK_NAME_PASTE,
  type ISheetDiscreteRangeLocation,
} from '@univerjs/sheets-ui'
import { enUsMarks, regionTypedCell } from './region-typing'
import type { UniverRuntime } from './univer-state'

// as Univer's own write, which ours replaces whole: what the paste lacks is reset
const RESET = { ...DEFAULT_STYLES, pd: DEFAULT_PADDING_DATA, bg: null, cl: null }

/** The style each paste that writes values leaves (null: the cell's own); others copy formats. */
const STYLES: Record<string, (pasted?: IStyleData) => IStyleData | null> = {
  [PREDEFINED_HOOK_NAME_PASTE.DEFAULT_PASTE]: (s) => ({
    ...RESET,
    ...s,
    bd: { ...RESET.bd, ...s?.bd },
  }),
  [PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_VALUE]: () => null,
  [PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_BESIDES_BORDER]: (s) => ({ ...s, bd: null }),
}

/** The pasted cell as the Region reads it, or kept as text; null where Univer's reading is right. */
function readCell(cell: ICellData, own: string | undefined, date1904: boolean): ICellData | null {
  const read = regionTypedCell(cell, own, date1904)
  if (read !== cell && read?.t === CellValueType.NUMBER) return read
  const text = (cell.p?.body?.dataStream ?? String(cell.v)).trim()
  const isText = isTextFormat(own)
  if ((read === cell && !isText) || !getNumfmtParseValueFilter(text)) return null
  return { v: text, t: isText ? CellValueType.STRING : CellValueType.FORCE_STRING }
}

export function installRegionPaste(runtime: UniverRuntime, date1904: () => boolean): void {
  const injector = runtime.univer.__getInjector()
  const clipboard = injector.get(ISheetClipboardService)

  // Univer reads the text of a cell whose number format Excel's HTML names as en-US
  const converter = (
    clipboard as unknown as { _htmlToUSM: { _getMsoNumfmtForNode(node: Element): string } }
  )._htmlToUSM
  const formatOf = converter._getMsoNumfmtForNode
  converter._getMsoNumfmtForNode = function (node) {
    return enUsMarks(node.textContent ?? '') ? '' : formatOf.call(this, node)
  }

  const write = (
    { unitId, subUnitId, range }: ISheetDiscreteRangeLocation,
    data: ObjectMatrix<ICellData>,
    styleOf: (pasted?: IStyleData) => IStyleData | null,
  ) => {
    const workbook = injector.get(IUniverInstanceService).getUnit<Workbook>(unitId)
    const sheet = workbook?.getSheetBySheetId(subUnitId)
    const cells = new ObjectMatrix<ICellData>()
    data.forValue((r, c, pasted) => {
      const [row, col] = [range.rows[r]!, range.cols[c]!]
      const own = sheet?.getComposedCellStyle(row, col)?.n?.pattern
      const read = pasted && readCell(pasted, own, date1904())
      if (!read) return
      const n = (read.s as IStyleData | undefined)?.n ?? (own ? { pattern: own } : null)
      const style = styleOf(pasted.s as IStyleData | undefined)
      const { v, t } = read
      cells.setValue(row, col, { v, t, p: null, ...((style || !own) && { s: { ...style, n } }) })
    })
    if (!cells.getSizeOf()) return { redos: [], undos: [] }
    const params = { unitId, subUnitId, cellValue: cells.getMatrix() }
    const undo = injector.invoke(SetRangeValuesUndoMutationFactory, params)
    return {
      redos: [{ id: SetRangeValuesMutation.id, params }],
      undos: [{ id: SetRangeValuesMutation.id, params: undo }],
    }
  }

  clipboard.addClipboardHook({
    id: 'gladoffice-region-paste',
    // after sheets-formula-ui's (10), which writes the pasted text over a formula
    priority: 11,
    onPasteCells(from, to, data, { pasteType }) {
      const styleOf = STYLES[pasteType]
      return from || !styleOf ? { redos: [], undos: [] } : write(to, data, styleOf)
    },
    onPastePlainText: (to, text) =>
      write(to, new ObjectMatrix({ 0: { 0: { v: text } } }), () => ({})),
  })
}
