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
  willLoseNumericPrecision,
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
import { escapeMarkup } from '@gladoffice/platform/escape'
import { copiedRows } from '@gladoffice/platform/table-records'
import { regionFormats } from '@gladoffice/sheets-core/region-formats'
import { regionValue } from '@gladoffice/sheets-core/region-input'
import { numberCell, regionTypedCell, sameEverywhere } from './region-typing'
import type { UniverRuntime } from './univer-state'

// as Univer's own write, which ours replaces whole: what the paste lacks is reset
const RESET = { ...DEFAULT_STYLES, pd: DEFAULT_PADDING_DATA, bg: null, cl: null }

/** The style each paste that writes values leaves (null: the cell's own); others copy formats. */
const STYLES: Record<string, undefined | ((pasted?: IStyleData) => IStyleData | null)> = {
  [PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_FORMAT]: undefined,
  [PREDEFINED_HOOK_NAME_PASTE.DEFAULT_PASTE]: (s) => ({
    ...RESET,
    ...s,
    bd: { ...RESET.bd, ...s?.bd },
  }),
  [PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_VALUE]: () => null,
  [PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_FORMULA]: () => null,
  [PREDEFINED_HOOK_NAME_PASTE.SPECIAL_PASTE_BESIDES_BORDER]: (s) => ({ ...s, bd: null }),
}

const FORMAT = 'mso-number-format'

/** The number format Excel's HTML names for a pasted cell; beside the cell, as Univer copies those. */
const excelFormats = new WeakMap<ICellData, string>()

/** In place of a format: a text cell of Google Sheets or LibreOffice, whatever its format. */
const MARKED_TEXT = 'text'

/** Google Sheets marks a cell's type and format; LibreOffice 26.2 writes the type too. */
function markedText(node: Element): string | undefined {
  const { sheetsValue = '', sheetsNumberformat = '' } = (node as HTMLElement).dataset
  if (/^\{\s*"1":\s*1\b/.test(sheetsNumberformat) || node.getAttribute('sdnum')?.endsWith(';@'))
    return '@'
  return /^\{\s*"1":\s*2\b/.test(sheetsValue) ? MARKED_TEXT : undefined
}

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
    return isTextFormat(format) || !sameEverywhere(node.textContent?.trim() ?? '') ? '' : format
  }
  // the style text is all that Univer's table keeps of a cell's element
  reader._getStyle = function (node, inherited) {
    const style = _getStyle.call(this, node, inherited)
    const format = node.matches('td, th') && (markedText(node) ?? formatOf.call(this, node))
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
      excelFormats.set(cell, pattern)
      if (isTextFormat(pattern)) cell.s = { ...(cell.s as IStyleData), n: { pattern } }
    })
    return table
  }
}

/** The number the text shows under Excel's format (`1,5 kg`), where the Region draws it so. */
function drawnNumber(text: string, pattern: string, date1904: boolean): ICellData | null {
  if (pattern === 'General') return null
  const region = regionFormats()
  const plain = (shown: string) => shown.replace(/\s+/g, ' ').trim()
  const digits = /-?\d(?:.*\d)?/.exec(text)?.[0] ?? ''
  // a date may stand in the order of its format, not the Region's
  const own = /d.*m|m.*d/.test(pattern) ? [{ ...region, shortDate: pattern }] : []
  for (const formats of [region, ...own]) {
    const read = regionValue(text, true, formats) ?? regionValue(digits, true, formats)
    const drawn = read && numfmt.format(pattern, read.v, { locale: region.locale, throws: false })
    if (drawn && plain(drawn) === plain(text))
      return numberCell({}, { v: read.v, z: pattern }, undefined, date1904)
  }
  return null
}

/** The pasted cell as the Region reads it, or kept as text; null where Univer's reading is right. */
function readCell(cell: ICellData, own: string | undefined, date1904: boolean): ICellData | null {
  const text = (cell.p?.body?.dataStream ?? String(cell.v)).trim()
  const excel = excelFormats.get(cell)
  const p = cell.p?.body?.textRuns?.length ? cell.p : null
  if (excel === MARKED_TEXT) return text ? { v: text, t: CellValueType.FORCE_STRING, p } : null
  const textFormat = [excel, own].find(isTextFormat)
  const foreign = !textFormat && excel && !sameEverywhere(text)
  const drawn = foreign && drawnNumber(text, excel, date1904)
  if (drawn) return drawn
  const read = regionTypedCell(cell, textFormat ?? own, date1904)
  if (read === cell) {
    // Univer can leave the original string in the mutation the journal saves.
    if (excel || textFormat || cell.p) return null
    const number = getNumfmtParseValueFilter(text)
    if (!number || (!number.z && willLoseNumericPrecision(text))) return null
    return numberCell({}, { ...number, v: Number(number.v) }, own, date1904)
  }
  if (read?.t === CellValueType.NUMBER) return read
  if (!textFormat) return { v: text, t: read?.t, p: null }
  return { v: text, t: read?.t, p, s: { n: { pattern: textFormat } } }
}

/**
 * Copied rows with a quoted cell as the HTML Univer reads: its own reader of plain text knows
 * no quotes, so a line break inside them began another row. Undefined for other text. Excel takes
 * the quotes off one quoted cell alone too, `"Hello"` from a text editor.
 */
export function quotedTable(text: string): string | undefined {
  if (!/(^|[\t\r\n])"/.test(text) || !/[\t\r\n]|^"(?:[^"]|"")+"$/.test(text)) return undefined
  const cell = (value: string) => `<td>${escapeMarkup(value).replaceAll('\n', '<br>')}</td>`
  const rows = copiedRows(text).map((row) => `<tr>${row.map(cell).join('')}</tr>`)
  return `<table>${rows.join('')}</table>`
}

export function installRegionPaste(runtime: UniverRuntime, date1904: () => boolean): void {
  const injector = runtime.univer.__getInjector()
  const clipboard = injector.get(ISheetClipboardService)

  keepExcelFormats((clipboard as unknown as { _htmlToUSM: HtmlReader })._htmlToUSM)

  const write = (
    { unitId, subUnitId, range }: ISheetDiscreteRangeLocation,
    data: ObjectMatrix<ICellData>,
    styleOf: undefined | ((pasted?: IStyleData) => IStyleData | null),
  ) => {
    const workbook = injector.get(IUniverInstanceService).getUnit<Workbook>(unitId)
    const sheet = workbook?.getSheetBySheetId(subUnitId)
    const cells = new ObjectMatrix<ICellData>()
    data.forValue((r, c, pasted) => {
      const [row, col] = [range.rows[r]!, range.cols[c]!]
      if (!styleOf) {
        // Paste Formats: Univer takes a format from what the text looks like
        if (pasted && isTextFormat(excelFormats.get(pasted)))
          cells.setValue(row, col, { s: { n: { pattern: '@' } } })
        return
      }
      const own = sheet?.getComposedCellStyle(row, col)?.n?.pattern
      const read = pasted && readCell(pasted, own, date1904())
      if (!read) return
      const n = (read.s as IStyleData | undefined)?.n ?? (own ? { pattern: own } : null)
      const style = styleOf(pasted.s as IStyleData | undefined)
      const { v, t, p = null } = read
      // no f: sheets-formula-ui made a formula of a text that begins with `=`
      const cell = { v, t, p, f: null, si: null }
      cells.setValue(row, col, style || !own ? { ...cell, s: { ...style, n } } : cell)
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
      const ours = !from && pasteType in STYLES
      return ours ? write(to, data, STYLES[pasteType]) : { redos: [], undos: [] }
    },
    onPastePlainText: (to, text) =>
      write(to, new ObjectMatrix({ 0: { 0: { v: text } } }), () => ({})),
  })
}
