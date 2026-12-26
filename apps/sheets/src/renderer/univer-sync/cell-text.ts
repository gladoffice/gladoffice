// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  type IStyleData,
  BooleanNumber,
  TextDecoration,
  BaselineOffset,
  CellValueType,
  type IRange,
  type ICellData,
} from '@univerjs/core'
import { getFontStyleString, FontCache } from '@univerjs/engine-render'
import type {
  WorkbookCellStyle,
  WorkbookRangeResult,
  WorkbookRichRun,
} from '../../shared/desktop-api'
import { escapeCssLeadingDigit } from '../edit-journal'
import { INDENT_STEP_PX } from '../selection-format'
import type { UniverWorksheet } from '../univer-state'
import { joinManualBreaks } from './wrap-autofit'

/// The cell xf's font as a text style — the base a rich-text document
/// inherits. Univer applies a cell's `s` font only to plain `v` cells; a `p`
/// document renders purely from its textRuns, so runs without explicit
/// formatting must carry the cell font themselves (Excel semantics: a run
/// without rPr uses the cell font).
export function cellFontTextStyle(style: WorkbookCellStyle | undefined): IStyleData {
  if (!style) return {}
  const font: IStyleData = {
    ...(style.fontFamily ? { ff: escapeCssLeadingDigit(style.fontFamily) } : {}),
    ...(style.fontSize ? { fs: style.fontSize } : {}),
    ...(style.bold ? { bl: BooleanNumber.TRUE } : {}),
    ...(style.italic ? { it: BooleanNumber.TRUE } : {}),
    ...(style.underline ? { ul: { s: BooleanNumber.TRUE } } : {}),
    ...(style.strikethrough ? { st: { s: BooleanNumber.TRUE } } : {}),
    ...(style.fontColor ? { cl: { rgb: style.fontColor } } : {}),
  }
  if (style.underlineStyle === 'double')
    font.ul = { s: BooleanNumber.TRUE, t: TextDecoration.DOUBLE }
  if (style.vertAlign) {
    font.va =
      style.vertAlign === 'subscript' ? BaselineOffset.SUBSCRIPT : BaselineOffset.SUPERSCRIPT
  }
  return font
}

/// The font subset of an already-composed Univer style — the rich-document
/// base for journal-replayed cells, whose family is already CSS-escaped.
export function fontTextStyleOf(s: IStyleData | null | undefined): IStyleData {
  if (!s) return {}
  return {
    ...(s.ff ? { ff: s.ff } : {}),
    ...(s.fs ? { fs: s.fs } : {}),
    ...(s.bl ? { bl: s.bl } : {}),
    ...(s.it ? { it: s.it } : {}),
    ...(s.ul?.s ? { ul: { s: BooleanNumber.TRUE } } : {}),
    ...(s.st?.s ? { st: { s: BooleanNumber.TRUE } } : {}),
    ...(s.cl?.rgb ? { cl: { rgb: s.cl.rgb } } : {}),
  }
}

/// Guards the float underflow in size * (shrunk / measured): 9 * (6/9)
/// is 5.999…, which must floor to 6, not 5.
export function scaledFontSize(size: number, scale: number): number {
  return Math.max(1, Math.floor(size * scale + 1e-6))
}

/// Excel shrink-to-fit: scale the font down until the widest line fits the
/// column (never wraps, never enlarges). Integer result — Univer ceils
/// fractional font sizes, which would overflow again. Excel keeps shrinking
/// as far as needed; clamp at 1pt to stay renderable.
export function shrinkToFitFontSize(
  text: string,
  fontSize: number,
  availablePx: number,
  measure: (line: string) => number,
): number | null {
  if (!(availablePx > 0)) return null
  let widest = 0
  for (const line of text.split(/\r\n|[\r\n]/)) widest = Math.max(widest, measure(line))
  if (!(widest > availablePx)) return null
  return Math.max(1, Math.floor((fontSize * availablePx) / widest))
}

/// centerContinuous anchors (content cells) → last column of their run: the
/// trailing BLANK cells sharing the alignment, up to the next content cell
/// or differently-aligned cell. Excel centers the anchor text across that
/// run without merging; single-cell runs are omitted.
export function centerContinuousRunEnds(
  cells: readonly WorkbookRangeResult['cells'][number][],
  range: IRange,
  styles: readonly WorkbookCellStyle[],
): Map<number, Map<number, number>> {
  const content = new Map<number, Map<number, boolean>>()
  for (const cell of cells) {
    if (
      cell.row < range.startRow ||
      cell.row > range.endRow ||
      cell.column < range.startColumn ||
      cell.column > range.endColumn
    ) {
      continue
    }
    const style = cell.styleIndex === undefined ? undefined : styles[cell.styleIndex]
    if (style?.horizontalAlignment !== 'centerContinuous') continue
    let rowRuns = content.get(cell.row)
    if (!rowRuns) content.set(cell.row, (rowRuns = new Map()))
    rowRuns.set(cell.column, (cell.value != null && cell.value !== '') || Boolean(cell.formula))
  }
  const ends = new Map<number, Map<number, number>>()
  for (const [row, rowRuns] of content) {
    for (const [column, hasContent] of rowRuns) {
      if (!hasContent) continue
      let end = column
      while (rowRuns.get(end + 1) === false) end += 1
      if (end === column) continue
      let rowEnds = ends.get(row)
      if (!rowEnds) ends.set(row, (rowEnds = new Map()))
      rowEnds.set(column, end)
    }
  }
  return ends
}

/// Shrink factor (≤1) for a shrinkToFit cell; 1 when the text already fits.
/// Rich runs are approximated with the cell font at the largest size in play
/// — per-run measurement isn't worth it for a fit heuristic.
export function shrinkScaleFor(
  worksheet: UniverWorksheet,
  row: number,
  column: number,
  text: string,
  style: WorkbookCellStyle,
  runs?: readonly WorkbookRichRun[],
  centerAcrossEnd?: number,
): number {
  const sheet = worksheet.getSheet()
  // The budget is the merge span's total width, or the centerContinuous run
  // the text centers across; only the anchor carries the text (covered
  // cells have nothing to shrink).
  const merge = sheet.getMergedCell(row, column)
  if (merge && (row !== merge.startRow || column !== merge.startColumn)) return 1
  let cellWidth = 0
  const endColumn = merge?.endColumn ?? centerAcrossEnd ?? column
  for (let c = merge?.startColumn ?? column; c <= endColumn; c += 1) {
    cellWidth += sheet.getColumnWidth(c)
  }
  const measureSize = Math.max(style.fontSize ?? 11, ...(runs ?? []).map((run) => run.size ?? 0))
  const { fontString } = getFontStyleString({ ...cellFontTextStyle(style), fs: measureSize })
  // 2+2 cell padding plus 1px blur offset (matches the #### rule), plus the
  // indent's left padding.
  const available = cellWidth - 5 - (style.indent ? style.indent * INDENT_STEP_PX : 0)
  const shrunk = shrinkToFitFontSize(text, measureSize, available, (line) =>
    line === '' ? 0 : FontCache.getMeasureText(line, fontString).width,
  )
  return shrunk === null ? 1 : shrunk / measureSize
}

/// A run with any explicit formatting came from an rPr, which is
/// authoritative for its boolean flags; a bare run inherits the cell font.
function runHasFormatting(run: WorkbookRichRun): boolean {
  return (
    run.bold ||
    run.italic ||
    run.underline ||
    run.strikethrough ||
    run.color !== undefined ||
    run.size !== undefined ||
    run.family !== undefined ||
    run.vertAlign !== undefined
  )
}

export function toRichTextDocument(
  text: string,
  runs: readonly WorkbookRichRun[] = [],
  // The cell font (cellFontTextStyle / fontTextStyleOf) — Univer applies a
  // cell's `s` font only to plain `v` cells, so a rich document's runs must
  // carry it themselves.
  base: IStyleData = {},
  // shrinkToFit factor (≤1): run-level sizes must scale along with the cell
  // font, or an rPr-sized run would keep overflowing the shrunken cell.
  fontScale = 1,
): ICellData['p'] {
  // Excel stores hard line breaks as CRLF (or bare \n); Univer's paragraph
  // break is a single \r — an unnormalized \r\n would leave a phantom empty
  // paragraph behind every break.
  const normalize = (value: string): string => value.replace(/\r\n?/g, '\n')
  const normalized = normalize(text)
  const hasBase = Object.keys(base).length > 0
  const textRuns = []
  let cursor = 0
  for (const run of runs) {
    const end = cursor + normalize(run.text).length
    textRuns.push({
      st: cursor,
      ed: end,
      ts: runHasFormatting(run)
        ? {
            ...base,
            ...(run.family ? { ff: escapeCssLeadingDigit(run.family) } : {}),
            ...(run.size ? { fs: scaledFontSize(run.size, fontScale) } : {}),
            bl: run.bold ? BooleanNumber.TRUE : BooleanNumber.FALSE,
            it: run.italic ? BooleanNumber.TRUE : BooleanNumber.FALSE,
            ul: { s: run.underline ? BooleanNumber.TRUE : BooleanNumber.FALSE },
            st: { s: run.strikethrough ? BooleanNumber.TRUE : BooleanNumber.FALSE },
            ...(run.color ? { cl: { rgb: run.color } } : {}),
            ...(run.vertAlign
              ? {
                  va:
                    run.vertAlign === 'subscript'
                      ? BaselineOffset.SUBSCRIPT
                      : BaselineOffset.SUPERSCRIPT,
                }
              : {}),
          }
        : base,
    })
    cursor = end
  }
  if (hasBase && cursor < normalized.length) {
    textRuns.push({ st: cursor, ed: normalized.length, ts: base })
  }
  // Univer document streams use \r as paragraph break and \n as section
  // break; a raw \n would split the cell into sections and drop later lines.
  // 1:1 replacement, so textRun offsets stay valid.
  const dataStream = `${normalized.replace(/\n/g, '\r')}\r\n`
  const paragraphs: Array<{ startIndex: number }> = []
  for (let i = 0; i < dataStream.length; i += 1) {
    if (dataStream[i] === '\r') paragraphs.push({ startIndex: i })
  }
  return {
    id: 'rich-cell',
    body: {
      dataStream,
      textRuns,
      paragraphs,
      sectionBreaks: [{ startIndex: dataStream.length - 1 }],
    },
    documentStyle: {},
  }
}

/// The cell the load writes for a constant value; a save compares with it (csv-source.ts).
export function constantCell(
  value: string | number | boolean | null | undefined,
  wraps: boolean,
  style?: WorkbookCellStyle,
): ICellData {
  const text = value ?? ''
  // without a type the grid makes a number in a cell with the format Text a text
  if (typeof text === 'number') return { v: text, t: CellValueType.NUMBER }
  if (typeof text !== 'string') return { v: text }
  // The document path keeps manual lines and supports justification. Without wrap Excel joins
  // the lines only visually, as Univer draws a plain value (multiline-text.ts).
  if (text.includes('\n') ? wraps : style?.horizontalAlignment === 'justify')
    return { p: toRichTextDocument(text, [], cellFontTextStyle(style)) }
  // Style-only cells (`<c r="B3" s="170"/>`, value null): `v: ''` would make them empty
  // STRINGS, and a formula referencing one then returns '' where Excel returns 0 (a serial-0
  // date shows 1900/1/0, a plain 0 shows 0 — not blank). `v: null` clears any earlier value.
  if (value === null || value === undefined) return { v: null }
  // FORCE_STRING distinguishes an empty shared or inline string from an erased cell. Excel keeps
  // such cells non-blank (=ref returns '', =ref+1 is #VALUE!, COUNTA counts it).
  return { v: text, t: text ? CellValueType.STRING : CellValueType.FORCE_STRING }
}

/// The text a cell holds, for every text save: `v` where `p` only shows its lines joined (an
/// .xlsx's partly formatted text in a cell that does not wrap, worksheet-patch.ts), else its
/// document's text, else what the grid shows (`shown`), but for the #### of a narrow column and
/// for line breaks, which a wrapped cell shows as a raw document stream (multiline-text.ts).
export function cellText(cell: ICellData | null | undefined | void, shown: () => string): string {
  const { v, p } = cell ?? {}
  const stream = p?.body?.dataStream
  if (stream !== undefined) {
    const text = stream.replace(/\r\n$/, '').replace(/\r/g, '\n')
    return typeof v === 'string' && joinManualBreaks(v) === text ? v : text
  }
  if (v === undefined || v === null || v === '') return ''
  if (typeof v === 'string' && /[\r\n]/.test(v)) return v
  const text = shown()
  return /^#+$/.test(text) ? String(v) : text
}
