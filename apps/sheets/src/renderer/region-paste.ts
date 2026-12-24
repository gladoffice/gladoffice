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
  numfmt,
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
import { regionFormats } from '@gladoffice/sheets-core/region-formats'
import { regionValue } from '@gladoffice/sheets-core/region-input'
import { enUsMarks, numberCell, regionTypedCell } from './region-typing'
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

/** The property that carries the number format Excel's HTML names to the paste. */
const FORMAT = 'mso-number-format'

/** Univer's HTML reader, as far as the paste changes it. */
interface HtmlReader {
  _getMsoNumfmtForNode(node: Element): string | undefined
  _getStyle(node: Element, inherited: string): string
  _parseTableByHtml(...args: unknown[]): ObjectMatrix<{ style?: string }>
  _parseTable(...args: unknown[]): { cellMatrix: ObjectMatrix<ICellData> }
}

/**
 * Univer reads a cell whose number format Excel's HTML names as en-US, and Text as a number:
 * such a cell comes as its text, and every table cell brings its format along.
 */
function keepExcelFormats(reader: HtmlReader): void {
  const { _getMsoNumfmtForNode: formatOf, _getStyle, _parseTableByHtml, _parseTable } = reader
  let source: ObjectMatrix<{ style?: string }>
  reader._getMsoNumfmtForNode = function (node) {
    const format = formatOf.call(this, node)
    return isTextFormat(format) || enUsMarks(node.textContent ?? '') ? '' : format
  }
  // the style text is all that Univer's table keeps of a cell's element
  reader._getStyle = function (node, inherited) {
    const style = _getStyle.call(this, node, inherited)
    const format = node.matches('td, th') && formatOf.call(this, node)
    return format ? `${style}${FORMAT}:${encodeURIComponent(format)};` : style
  }
  reader._parseTableByHtml = function (...args) {
    return (source = _parseTableByHtml.apply(this, args))
  }
  reader._parseTable = function (...args) {
    const table = _parseTable.apply(this, args)
    table.cellMatrix.forValue((row, column, cell) => {
      const [, format] = source.getValue(row, column)?.style?.split(`${FORMAT}:`) ?? []
      if (!format) return
      const pattern = decodeURIComponent(format.split(';')[0]!)
      cell.custom = { [FORMAT]: pattern }
      if (isTextFormat(pattern)) cell.s = { ...(cell.s as IStyleData), n: { pattern } }
    })
    return table
  }
}

/** The number the text shows under Excel's format (`1,5 kg`), where the Region draws it so. */
function drawnNumber(text: string, pattern: string, date1904: boolean): ICellData | null {
  if (pattern === 'General') return null
  const read = regionValue(text, true) ?? regionValue(/-?\d(?:.*\d)?/.exec(text)?.[0] ?? '', true)
  if (!read) return null
  const { locale } = regionFormats()
  const drawn = numfmt.format(pattern, read.v, { locale, throws: false })
  const plain = (shown: string) => shown.replace(/\s+/g, ' ').trim()
  if (plain(drawn) !== plain(text)) return null
  return numberCell({}, { v: read.v, z: pattern }, undefined, date1904)
}

/** The pasted cell as the Region reads it, or kept as text; null where Univer's reading is right. */
function readCell(cell: ICellData, own: string | undefined, date1904: boolean): ICellData | null {
  const text = (cell.p?.body?.dataStream ?? String(cell.v)).trim()
  const excel = cell.custom?.[FORMAT] as string | undefined
  const textFormat = [excel, own].find(isTextFormat)
  if (!textFormat && excel && enUsMarks(text)) {
    const drawn = drawnNumber(text, excel, date1904)
    if (drawn) return drawn
  }
  const read = regionTypedCell(cell, textFormat ?? own, date1904)
  if (read !== cell && read?.t === CellValueType.NUMBER) return read
  if (read === cell || !getNumfmtParseValueFilter(text)) return null
  return { v: text, t: read?.t, ...(textFormat && { s: { n: { pattern: textFormat } } }) }
}

export function installRegionPaste(runtime: UniverRuntime, date1904: () => boolean): void {
  const injector = runtime.univer.__getInjector()
  const clipboard = injector.get(ISheetClipboardService)

  keepExcelFormats((clipboard as unknown as { _htmlToUSM: HtmlReader })._htmlToUSM)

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
