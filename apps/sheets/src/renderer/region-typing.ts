// SPDX-License-Identifier: Apache-2.0
// The cell editor shows and reads numbers and dates as the Region writes them
// (docs/spec/editors/spreadsheet.md, Region formats, Typed values and CSV files). Univer's
// own editor (sheets-numfmt-ui) shows and reads en-US text only.
import { CellValueType, isTextFormat, numfmt, type ICellData } from '@univerjs/core'
import { AFTER_CELL_EDIT, BEFORE_CELL_EDIT, SheetInterceptorService } from '@univerjs/sheets'
import { regionFormats, type RegionFormats } from '@gladoffice/sheets-core/region-formats'
import { regionValue, type RegionValue } from '@gladoffice/sheets-core/region-input'
import type { UniverRuntime } from './univer-state'

type Cell = ICellData | null | undefined

const EN_NUMBER = /^-?\d*\.?\d+(?:e[+-]?\d+)?%?$/i
const DAYS_1904 = 1462
// digits with a mark, and no month in words, which is the same date everywhere
const MARKED = /^(?!.*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))(?=.*\d).*[.,/]/i

/** The editor's text of a number (or the percent Univer shows) with the Region's decimal. */
export function regionEditorCell(cell: Cell): Cell {
  const { locale, decimal } = regionFormats()
  if (locale === 'en-US' || !cell || cell.f || cell.si) return cell
  const number = cell.t === CellValueType.NUMBER || (typeof cell.v === 'number' && !cell.t)
  if (!number) return cell
  const text = String(cell.v)
  return EN_NUMBER.test(text) ? { ...cell, v: text.replace('.', decimal) } : cell
}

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

/** Univer would read the text as en-US (`1.5`, `3/9/2016`), and the Region is another. */
export function enUsMarks(text: string): boolean {
  return regionFormats().locale !== 'en-US' && MARKED.test(text)
}

/**
 * The typed cell as the Region reads it; the cell itself for formulas and what Univer reads. The
 * one place that keeps a text as it is where `pattern`, the format the cell shows, is Text.
 */
export function regionTypedCell(cell: Cell, pattern: string | undefined, date1904: boolean): Cell {
  if (!cell || cell.f || cell.si) return cell
  const typed = cell.p?.body?.dataStream?.replace(/\r\n$/, '') ?? cell.v
  if (cell.t === CellValueType.FORCE_STRING) return cell
  if (typeof typed === 'string' && isTextFormat(pattern))
    return typed && cell.t !== CellValueType.STRING ? { ...cell, t: CellValueType.STRING } : cell
  if (typeof typed !== 'string' || typed.startsWith('=') || richText(cell)) return cell
  const text = typed.trim()
  const read = regionValue(text, true)
  if (!read) return enUsMarks(text) ? { ...cell, t: CellValueType.FORCE_STRING } : cell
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
  const isDate = read.z !== undefined && numfmt.getFormatInfo(read.z).type.startsWith('date')
  const value: ICellData = {
    ...rest,
    v: isDate && date1904 ? read.v - DAYS_1904 : read.v,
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
 * number or date as `formats` (`regionCsvFormats`) writes it, else text; null without them
 * (en-US) and for an empty field.
 * Only a date takes a format: a grouped number stays General, as the engine keeps it.
 */
export function regionCsvCell(
  field: string,
  date1904: boolean,
  formats: RegionFormats | undefined,
): ICellData | null {
  if (!formats || !field) return null
  const read = regionValue(field, false, formats)
  if (!read) return { v: field, t: CellValueType.STRING }
  const isDate = read.z !== undefined && numfmt.isDateFormat(read.z)
  return numberCell({}, isDate ? read : { v: read.v }, undefined, date1904)
}

/** Shows and reads the edited cell by the Region, around Univer's own reading. */
export function installRegionTyping(
  runtime: UniverRuntime,
  date1904: () => boolean,
): { dispose(): void } {
  const service = (runtime.univer as unknown as { __getInjector(): { get<T>(token: unknown): T } })
    .__getInjector()
    .get<SheetInterceptorService>(SheetInterceptorService)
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
      const read = regionTypedCell(value as Cell, pattern, date1904())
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
