// SPDX-License-Identifier: Apache-2.0
// The cell editor shows and reads numbers and dates as the Region writes them
// (docs/spec/editors/spreadsheet.md, Region formats, Typed values and CSV files). Univer's
// own editor (sheets-numfmt-ui) shows and reads en-US text only.
import {
  CellValueType,
  getNumfmtParseValueFilter,
  isTextFormat,
  numfmt,
  type ICellData,
} from '@univerjs/core'
import { AFTER_CELL_EDIT, BEFORE_CELL_EDIT, SheetInterceptorService } from '@univerjs/sheets'
import { DATE_1904_OFFSET, isCalendarDatePattern } from '@gladoffice/sheets-core/number-format'
import { regionFormats, type RegionFormats } from '@gladoffice/sheets-core/region-formats'
import { csvAmount, regionValue, type RegionValue } from '@gladoffice/sheets-core/region-input'
import { halfWidthFormula } from '@gladoffice/sheets-core/typed-formula'
import { LexerTreeBuilder } from '@univerjs/engine-formula'
import type { UniverRuntime } from './univer-state'

type Cell = ICellData | null | undefined

const EN_NUMBER = /^-?\d*\.?\d+(?:e[+-]?\d+)?%?$/i
// digits alone, with a sign, an exponent or a percent; a time; a month and its four-digit year
const PLAIN =
  /^(?:[+-]?\d+(?:e[+-]?\d+)?\s*%?|\d\d?(?::\d\d?){0,2}(?:\s*[ap]m?)?|\d{4}-\d\d?|\d\d?-\d{4})$/i
const MONTH = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i

/** The editor's text of a number (or the percent Univer shows) with the Region's decimal. */
export function regionEditorCell(cell: Cell): Cell {
  const { locale, decimal } = regionFormats()
  if (locale === 'en-US' || !cell || cell.f || cell.si) return cell
  const number = cell.t === CellValueType.NUMBER || (typeof cell.v === 'number' && !cell.t)
  if (!number) return cell
  const text = String(cell.v)
  return EN_NUMBER.test(text) ? { ...cell, v: text.replace('.', decimal) } : cell
}

/** A rule's number, held as text, as the Region writes it; any other text as it is. */
export const regionNumber = (value: string | number | undefined) =>
  String(regionEditorCell({ v: value ?? '', t: CellValueType.NUMBER })!.v)

/** Rich text Univer keeps as text: a superscript (`10²`), a link, a list, two paragraphs. */
function richText(cell: ICellData): boolean {
  const { textRuns, paragraphs = [], customRanges, customBlocks } = cell.p?.body ?? {}
  return (
    !!textRuns?.some((run) => run.ts?.va) ||
    paragraphs.length > 1 ||
    paragraphs.some((paragraph) => paragraph.bullet) ||
    !!customRanges?.length ||
    !!customBlocks?.length
  )
}

// The only texts Univer's en-US reader may get. In `24 May 05` a Region whose date starts with the
// year leaves open which number that is.
export function sameEverywhere(text: string): boolean {
  const { locale, shortDate } = regionFormats()
  if (locale === 'en-US' || PLAIN.test(text)) return true
  return MONTH.test(text) && (!shortDate.startsWith('y') || /\d{4}|^\D*\d+\D*$/.test(text))
}

/**
 * The typed cell as the Region reads it; the cell itself for formulas and what Univer reads. The
 * one place that keeps a text as it is where `pattern`, the format the cell shows, is Text.
 */
export function regionTypedCell(cell: Cell, pattern: string | undefined, date1904: boolean): Cell {
  const asText = isTextFormat(pattern)
  if (!cell || cell.si || (cell.f && !asText)) return cell
  const typed = cell.f ?? cell.p?.body?.dataStream?.replace(/\r\n$/, '') ?? cell.v
  if (cell.t === CellValueType.FORCE_STRING) return cell
  if (typeof typed !== 'string' || !typed || (asText && cell.t === CellValueType.STRING))
    return cell
  if (asText) return { ...cell, ...(cell.f && { v: typed, f: null }), t: CellValueType.STRING }
  if (typed.startsWith('=') || richText(cell)) return cell
  const text = typed.trim()
  let read = regionValue(text, true)
  if (!read && sameEverywhere(text)) {
    if (!date1904) return cell
    const parsed = getNumfmtParseValueFilter(text)
    if (!parsed?.z || !isCalendarDatePattern(parsed.z)) return cell
    read = { v: Number(parsed.v), z: parsed.z }
  }
  if (!read && !getNumfmtParseValueFilter(text)) return cell
  if (!read) return { ...cell, t: CellValueType.FORCE_STRING }
  const { p: _, ...rest } = cell
  return numberCell(rest, read, pattern, date1904)
}

/** The cell with the number read, and its format where the cell has none that shows it. */
export function numberCell(
  rest: ICellData,
  read: RegionValue,
  pattern: string | undefined,
  date1904: boolean,
): ICellData {
  // a duration (`[h]:mm`) and a time of day are no dates
  const isDate = read.z !== undefined && isCalendarDatePattern(read.z)
  const value: ICellData = {
    ...rest,
    v: isDate && date1904 ? read.v - DATE_1904_OFFSET : read.v,
    t: CellValueType.NUMBER,
  }
  // as Univer does: a format only where the cell has none or one of another kind
  const keep =
    !read.z ||
    (pattern !== undefined &&
      numfmt.getFormatInfo(pattern).type === numfmt.getFormatInfo(read.z).type)
  return keep ? value : { ...value, s: { n: { pattern: read.z! } } }
}

/**
 * A Data › From Text/CSV field read as the engine reads an opened CSV's (`CsvRegion`): a
 * number or date as `formats` (`regionCsvFormats`) writes it; null for a text.
 * A number whose format would hide digits (a third decimal, an exponent) stays General.
 */
export function regionCsvCell(
  field: string,
  date1904: boolean,
  formats: RegionFormats,
): ICellData | null {
  const amount = csvAmount(field, formats)
  if (amount) return numberCell({}, amount, undefined, date1904)
  const read = regionValue(field, false, formats)
  if (!read) return null
  const hides = /e/i.test(field) || /\d{3}$/.test(field.split(formats.decimal)[1] ?? '')
  return numberCell({}, hides ? { v: read.v } : read, undefined, date1904)
}

/** The cell with the formula its full-width text stands for; the cell itself where it is none. */
function typedFormula(cell: Cell, lexer: LexerTreeBuilder): Cell {
  const typed = cell?.f ?? (cell?.t ? undefined : cell?.v)
  const half = typeof typed === 'string' ? halfWidthFormula(typed) : null
  if (!half) return cell
  const f = half + ')'.repeat(lexer.checkIfAddBracket(half))
  // a row of full-width equals signs is a line drawn in text
  return typeof lexer.treeBuilder(f) === 'string' ? cell : { ...cell, f, v: null, si: null }
}

/** Shows and reads the edited cell by the Region, around Univer's own reading. */
export function installRegionTyping(
  runtime: UniverRuntime,
  date1904: () => boolean,
): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const service = injector.get(SheetInterceptorService)
  const lexer = injector.get(LexerTreeBuilder)
  // Univer's own handlers take priority 0, its last one -1 ends the chain: shown after
  // sheets-numfmt-ui chose the raw number, read before it reads en-US
  const shown = service.writeCellInterceptor.intercept(BEFORE_CELL_EDIT, {
    priority: -0.5,
    handler: (value, _context, next) => next(regionEditorCell(value as Cell) as typeof value),
  })
  const read = service.writeCellInterceptor.intercept(AFTER_CELL_EDIT, {
    priority: 10,
    handler: (value, context, next) => {
      const pattern = context.worksheet.getComposedCellStyle(context.row, context.col)?.n?.pattern
      const entered = isTextFormat(pattern) ? value : typedFormula(value as Cell, lexer)
      const read = regionTypedCell(entered as Cell, pattern, date1904())
      // Univer keeps a text by the cell's own Text format, not by its row's or column's
      const keep = read !== value && read?.t === CellValueType.STRING
      return next((keep ? { ...read, t: CellValueType.FORCE_STRING } : read) as typeof value)
    },
  })
  return {
    dispose() {
      shown()
      read()
    },
  }
}
