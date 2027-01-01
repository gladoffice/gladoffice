// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Lays the active sheet out as print HTML from the live Univer model —
/// display strings (number formats applied), cell styles, merges, and the
/// sheet's effective page setup (print areas, repeated title rows, gridlines,
/// headings, header/footer). The main process turns the HTML into a PDF.

import { BorderStyleTypes, type IStyleData } from '@univerjs/core'
import { getFontStyleString } from '@univerjs/engine-render'
import { htmlLang, type Lang } from '@gladoffice/i18n'
import { columnIndex, columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'

import type { WorkbookExportPdfRequest } from '../shared/desktop-api'
import { gradientCss } from './cell-gradient'
import {
  buildHeaderFooterTemplate,
  round,
  sectionPictures,
  type HeaderFooterPictures,
  type PageVariant,
} from './print-header-footer'
import {
  acrossSpans,
  bodySpans,
  fitToPageScale,
  MAX_PRINT_SCALE,
  MIN_PRINT_SCALE,
  type PrintAreaHeights,
} from './print-scale'
import type { EffectivePageSetup, HeaderFooterPair } from './print-settings'
import {
  finitePt,
  linesBetween,
  measureText,
  mergeMaps,
  pageBreakLines,
  printedCells,
  rowReader,
  shownLines,
  shownVisual,
  usedArea,
  type PrintArea,
  type ShownLines,
} from './print-lines'
import type { PrintVisual, PrintVisualSnapshot } from './print-visuals'
import {
  cellPictureHtml,
  pictureBox,
  rowHeightPt,
  type PrintCellPicture,
} from './print-cell-pictures'
import { paperInches, printPaper } from './print-paper'
import { joinManualBreaks } from './univer-sync/wrap-autofit'
import { getLang, t } from './i18n/locale'
import { formatNumber } from './i18n/numbers'
import { repeatCellText } from './long-text-render'
import {
  distributedStyleOf,
  fontMeasure,
  layoutDistributed,
  type LineAlign,
} from './distributed-align'
import { escapeMarkup } from '@gladoffice/platform/escape'

export {
  renderHeaderFooterHtml,
  sectionPictures,
  type HeaderFooterPictureImage,
} from './print-header-footer'

class PrintError extends Error {}

/// Chromium lays the print body out with Calibri 11pt unless the cell says
/// otherwise; a text row is at least one line plus the cell padding tall,
/// which can exceed Excel's saved row height by a point or so — the
/// fit-to-page pagination must count the printed height, not the saved one.
const LINE_HEIGHT_FACTOR = 1.25
const CELL_VERTICAL_PADDING_PT = 2
const DEFAULT_FONT_SIZE_PT = 11
/// The row/column heading strip (8.5pt text, padding, border).
const HEADING_ROW_HEIGHT_PT = 14

/**
 * UI-language CJK fallback for the print stack (mirrors the :lang() variables in styles.css),
 * then the subsets the grid appends to its canvas fonts (lazy-fonts.ts), which the print
 * frame carries (print-pages.ts, scriptFallbackRules)
 */
function printCjkFonts(lang: Lang): string {
  const scripts = "'Noto Sans CJK GO', 'Noto Sans Arabic'"
  switch (lang) {
    case 'ja':
      return `'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic UI', 'Yu Gothic', 'Meiryo', ${scripts}`
    case 'ko':
      return `'Apple SD Gothic Neo', 'Malgun Gothic', ${scripts}`
    case 'zh-TW':
      return `'PingFang TC', 'Microsoft JhengHei', ${scripts}`
    default:
      return `'PingFang SC', ${scripts}`
  }
}

export const MAX_PRINT_CELLS = 50_000

/// The ICellData fields that say what a cell holds.
interface PrintValue {
  readonly v?: unknown
  readonly t?: number | null | undefined
  readonly p?: unknown
  readonly f?: string | null | undefined
}

/// The slice of the Univer facade the layout needs (structural, so the
/// caller passes the FWorksheet through a cast).
export interface PrintWorksheet {
  getLastRow(): number
  getLastColumn(): number
  getRowHeight(row: number): number
  getColumnWidth(column: number): number
  getMergedRanges(): {
    getRow(): number
    getColumn(): number
    getWidth(): number
    getHeight(): number
  }[]
  getRange(
    row: number,
    column: number,
    numRows: number,
    numColumns: number,
  ): {
    getDisplayValues(): string[][]
    getCellDatas(): (PrintValue | null | undefined | void)[][]
  }
  getRange(
    row: number,
    column: number,
  ): { getCellStyleData(): PrintCellStyle | null; getCellData(): PrintCellData | null }
  /// Hidden and filtered lines; a sheet without it shows them all.
  getSheet?(): { getRowVisible(row: number): boolean; getColVisible(column: number): boolean }
}

/// The text style of a rich-text run (Univer ITextStyle fields the layout reads).
interface PrintTextStyle {
  readonly bl?: number
  readonly it?: number
  readonly ul?: { s?: number; t?: number } | null
  readonly st?: { s?: number } | null
  readonly fs?: number
  readonly ff?: string | null
  readonly cl?: { rgb?: string | null } | null
  /// BaselineOffset: 2 subscript, 3 superscript
  readonly va?: number
}

/// The ICellData fields the layout reads: a rich-text cell's document.
interface PrintCellData {
  readonly custom?: Record<string, unknown> | null
  readonly p?: {
    readonly body?: {
      readonly dataStream?: string
      readonly textRuns?: readonly { st: number; ed: number; ts?: PrintTextStyle | null }[]
    }
  } | null
}

/// The IStyleData fields the layout reads (all optional in Univer).
interface PrintCellStyle {
  readonly bl?: number
  readonly it?: number
  readonly ul?: { s?: number; t?: number } | null
  readonly st?: { s?: number } | null
  readonly fs?: number
  readonly ff?: string | null
  readonly cl?: { rgb?: string | null } | null
  readonly bg?: { rgb?: string | null } | null
  readonly ht?: number
  readonly vt?: number
  readonly tb?: number
  /// Indent: Univer keeps it as left padding in px (INDENT_STEP_PX a step).
  readonly pd?: { l?: number } | null
  readonly tr?: { a?: number; v?: number } | null
  readonly bd?: Partial<
    Record<'t' | 'b' | 'l' | 'r', { s?: number; cl?: { rgb?: string | null } | null } | null>
  > | null
}

/// Print weight of a cell border by Univer BorderStyleTypes value: Excel
/// prints thin at 0.75pt (1px @ 96dpi), medium at 1.5pt and thick at
/// 2.25pt — the same 1 : 2 : 3 ladder the grid draws. Dash patterns keep
/// printing solid (unchanged); only the weight is mapped here.
export function printBorderWidthPt(style: number | undefined): number {
  switch (style) {
    case BorderStyleTypes.MEDIUM:
    case BorderStyleTypes.MEDIUM_DASHED:
    case BorderStyleTypes.MEDIUM_DASH_DOT:
    case BorderStyleTypes.MEDIUM_DASH_DOT_DOT:
      return 1.5
    case BorderStyleTypes.THICK:
      return 2.25
    default:
      return 0.75
  }
}

export function buildSheetPrintPayload(
  worksheet: PrintWorksheet,
  setup: EffectivePageSetup,
  workbookName: string,
  sheetName: string,
  pictures: HeaderFooterPictures = new Map(),
  visuals: PrintVisualSnapshot = { visuals: [], css: '' },
  options: { readonly chartSheet?: boolean; readonly emptyAllowed?: boolean } = {},
): WorkbookExportPdfRequest {
  const margins = setup.margins
  const pageSize = printPaper(setup.paperSize)
  const landscape = setup.orientation === 'landscape'
  const lines = shownLines(worksheet)
  const cellPictures = visuals.cellPictures ?? []
  const pictureIn = new Map(cellPictures.map((at) => [`${at.row}:${at.column}`, at.url ?? '']))
  const shownVisuals = options.chartSheet
    ? []
    : visuals.visuals.flatMap((visual) => shownVisual(visual, worksheet, lines) ?? [])
  // A chart sheet has no cells: its chart prints alone, as large as the page allows.
  const areas = options.chartSheet
    ? []
    : setup.printAreas.length > 0
      ? setup.printAreas.map(parseArea)
      : [
          runOnArea(
            worksheet,
            usedArea(worksheet, shownVisuals, lines, cellPictures),
            lines,
            cellPictures,
          ),
        ]
  const titles = setup.printTitles ? parseTitleRows(setup.printTitles) : null
  const headings = setup.printHeadings
  const gridlines = setup.printGridlines
  const rowHeaderPt = headings ? 24 : 0

  const leftTitles = setup.titleColumns
  // the title columns that stand to the left of an area's own on all of its pages
  const headColumns = (area: PrintArea) =>
    leftTitles && leftTitles.start <= area.startColumn
      ? linesBetween(leftTitles.start, leftTitles.end, lines.column)
      : []
  const widths: PrintAreaHeights[] = []
  let totalCells = 0
  for (const area of areas) {
    const rows = area.endRow - area.startRow + 1
    const columns = area.endColumn - area.startColumn + 1
    if (rows < 1 || columns < 1) throw new PrintError(t('appPrintNothing'))
    const extra = headColumns(area).filter((c) => c < area.startColumn || c > area.endColumn)
    totalCells += printedCells(area, lines, extra.length)
  }
  // the layout builds one HTML string and the PDF export a picture per page: a memory limit
  if (totalCells > MAX_PRINT_CELLS)
    throw new PrintError(
      t('appPrintTooManyCells', {
        cells: formatNumber(totalCells, getLang()),
        max: formatNumber(MAX_PRINT_CELLS, getLang()),
      }),
    )

  let maxContentWidthPt = 0
  const tables: string[] = []
  const areaHeights: PrintAreaHeights[] = []
  if (options.chartSheet) {
    const paper = paperInches(pageSize, landscape)
    const page = chartSheetArea(
      visuals.visuals,
      (paper.width - margins.left - margins.right) * 72,
      (paper.height - margins.top - margins.bottom) * 72,
    )
    tables.push(page.html)
    areaHeights.push({ repeatedHeightPt: 0, rowHeightsPt: [page.heightPt] })
    maxContentWidthPt = page.widthPt
  }
  for (const range of areas) {
    const areaRows = linesBetween(range.startRow, range.endRow, lines.row)
    const titleColumns = headColumns(range)
    const inTitles = (c: number) => !!leftTitles && c >= leftTitles.start && c <= leftTitles.end
    const isTitleColumn = (c: number) => inTitles(c) && leftTitles!.start <= range.startColumn
    // Excel leaves the others in their place and repeats them on the pages after it, as title rows
    const staysTitle = (c: number) => inTitles(c) && !isTitleColumn(c)
    const body = linesBetween(range.startColumn, range.endColumn, (c) => !isTitleColumn(c))
    const bodyColumns = body.filter(lines.column)
    const areaColumns = [...titleColumns, ...bodyColumns]
    const area = {
      ...range,
      startColumn: Math.min(range.startColumn, ...titleColumns),
      endColumn: Math.max(range.endColumn, ...titleColumns),
    }
    const columns = area.endColumn - area.startColumn + 1
    const visible = (c: number) =>
      (isTitleColumn(c) || (c >= range.startColumn && c <= range.endColumn)) && lines.column(c)
    // an area of hidden cells alone gets no page
    if (areaRows.length === 0 || areaColumns.length === 0) continue
    const read = rowReader(worksheet, area)
    // Excel leaves title rows below the area's first row in their place and repeats them on the
    // pages after it (docs/spec/editors/spreadsheet.md, Title rows inside the printed rows)
    const inBody = titles !== null && titles.start > area.startRow
    const own = { start: area.startRow, end: area.endRow }
    const parts =
      titles && !inBody ? [titles, { ...own, start: Math.max(own.start, titles.end + 1) }] : [own]
    const mergesOf = (rows: typeof parts) =>
      mergeMaps(worksheet, area, { ...lines, column: visible }, rows)
    let merges = mergesOf(parts)
    // a hidden column keeps its place with no width
    const columnWidthsPt = Array.from({ length: columns }, (_, offset) =>
      visible(area.startColumn + offset)
        ? finitePt(worksheet.getColumnWidth(area.startColumn + offset), 64) * 0.75
        : 0,
    )
    const widthOf = (c: number) => columnWidthsPt[c - area.startColumn]!
    const repeated = [...titleColumns, ...bodyColumns.filter(staysTitle)]
    maxContentWidthPt = Math.max(
      maxContentWidthPt,
      rowHeaderPt + columnWidthsPt.reduce((total, width) => total + width, 0),
    )

    // The width of the empty cells next to (row, column) on one side, up to the
    // first cell with content, a merge, or the area's edge.
    const textAt = (row: number, column: number) =>
      row >= area.startRow && row <= area.endRow
        ? (read(row).display[column - area.startColumn] ?? '')
        : cellDisplay(worksheet, row, column)
    const freeWidthPt = (row: number, column: number, step: 1 | -1): number => {
      let width = 0
      for (let c = column + step; c >= area.startColumn && c <= area.endColumn; c += step) {
        const key = `${row}:${c}`
        if (merges.covered.has(key) || merges.anchors.has(key) || textAt(row, c) !== '') break
        if (pictureIn.has(key)) break
        width += columnWidthsPt[c - area.startColumn] ?? 0
      }
      return width
    }

    // Left edge of each area column and top of each printed row, for the
    // floating visuals anchored in this area.
    const columnLeftPt: number[] = []
    let leftPt = rowHeaderPt
    for (const c of [...titleColumns, ...body]) {
      columnLeftPt[c - area.startColumn] = leftPt
      leftPt += widthOf(c)
    }
    const rowTopPt = new Map<number, number>()
    let topPt = headings ? HEADING_ROW_HEIGHT_PT : 0

    // Printed height of the row just laid out by bodyRow (saved height, or
    // taller when a cell's text line does not fit it).
    let printedRowHeightPt = 0
    // manual page breaks, marked for the page cutter (print-pages.ts)
    const isTitle = (row: number) => titles !== null && row >= titles.start && row <= titles.end
    const titleMark = (row: number) => (inBody && isTitle(row) ? ' data-title-row' : '')
    const breakRows = pageBreakLines(
      areaRows.filter((row) => inBody || !isTitle(row)),
      setup.rowBreaks,
    )
    const breakColumns = pageBreakLines(bodyColumns, setup.colBreaks)
    const breakMark = (starts: boolean) => (starts ? ' data-page-break' : '')
    const bodyRow = (row: number): string => {
      const cells: string[] = []
      let textHeightPt = 0
      if (headings) {
        cells.push(`<th class="hd">${row + 1}</th>`)
      }
      for (const column of areaColumns) {
        const key = `${row}:${column}`
        if (merges.covered.has(key)) continue
        const anchor = merges.anchors.get(key)
        const span = anchor ? ` rowspan="${anchor.rowSpan}" colspan="${anchor.columnSpan}"` : ''
        // a merge whose first row or column is hidden still shows its text
        const at = anchor ?? { row, column }
        const text = anchor?.isRest ? '' : textAt(at.row, at.column)
        const rawValue = read(at.row).raw[at.column - area.startColumn]
        const range = worksheet.getRange(at.row, at.column)
        const style = range.getCellStyleData()
        if (text !== '' && !anchor) {
          textHeightPt = Math.max(
            textHeightPt,
            (style?.fs ?? DEFAULT_FONT_SIZE_PT) * LINE_HEIGHT_FACTOR + CELL_VERTICAL_PADDING_PT,
          )
        }
        const data = anchor?.isRest ? null : range.getCellData()
        const fill = data?.custom?.horizontalAlignment === 'fill'
        const kind = style?.ul?.s === 1 && data?.custom?.accountingUnderline
        const shown = fill
          ? repeatCellText(
              text,
              getFontStyleString(style as IStyleData | null).fontString,
              (columnWidthsPt[column - area.startColumn] ?? 0) / 0.75 - 4,
            )
          : drawnText(text, style, data)
        const content = kind
          ? `<span style="display:block;border-bottom:${kind === 'doubleAccounting' ? '3px double' : '1px solid'} currentColor">${cellContentHtml(shown, data)}</span>`
          : cellContentHtml(shown, data)
        const align = horizontalAlign(style, rawValue)
        const picture = pictureIn.get(`${at.row}:${at.column}`)
        if (picture !== undefined) {
          const box = pictureBox(worksheet, lines, { row, column }, at)
          cells.push(
            `<td${span} style="${cellCss(style, align, gridlines)};position:relative">` +
              (picture && cellPictureHtml(picture, box)) +
              `</td>`,
          )
          continue
        }
        const distributed =
          text !== '' && !style?.tr ? distributedStyleOf(style as IStyleData | null) : null
        if (distributed) {
          // the grid's layout, placed unit by unit (distributed-align.ts)
          let widthPt = 0
          for (let c = column; c <= (anchor?.endColumn ?? column); c += 1) {
            widthPt += columnWidthsPt[c - area.startColumn] ?? 0
          }
          let heightPt = 0
          for (const r of linesBetween(row, anchor?.endRow ?? row, lines.row)) {
            heightPt += rowHeightPt(worksheet, r)
          }
          const lineAlign: LineAlign = distributed.align === 'general' ? align : distributed.align
          cells.push(
            `<td${span} style="${cellCss(style, align, gridlines)};padding:0">` +
              distributedHtml(text, style, lineAlign, distributed, widthPt, heightPt) +
              `</td>`,
          )
          continue
        }
        // Excel runs unwrapped text on into empty neighbours; numbers show in their cell
        const runsOn = !anchor && runsOnText(text, style, data, rawValue)
        const freeLeftPt = runsOn && align !== 'left' ? freeWidthPt(row, column, -1) : 0
        const freeRightPt = runsOn && align !== 'right' ? freeWidthPt(row, column, 1) : 0
        const css =
          cellCss(kind ? { ...style, ul: null } : style, align, gridlines) +
          (fill ? ';padding:1pt 1.5pt' : '')
        if (freeLeftPt > 0 || freeRightPt > 0) {
          cells.push(
            `<td${span} style="${css};position:relative;overflow:visible">` +
              runOnHtml(content, style, align, freeLeftPt, freeRightPt) +
              `</td>`,
          )
        } else cells.push(`<td${span} style="${css}">${content}</td>`)
      }
      const heightPt = rowHeightPt(worksheet, row)
      printedRowHeightPt = Math.max(heightPt, textHeightPt)
      return `<tr${breakMark(breakRows.has(row))}${titleMark(row)} style="height:${round(heightPt)}pt">${cells.join('')}</tr>`
    }

    const headParts: string[] = []
    let repeatedHeightPt = headings ? HEADING_ROW_HEIGHT_PT : 0
    if (headings) {
      const letters = areaColumns.map((column) => `<th class="hd">${columnLabel(column)}</th>`)
      headParts.push(`<tr><th class="hd"></th>${letters.join('')}</tr>`)
    }
    const headPt = repeatedHeightPt
    if (titles && titles.start <= area.endRow) {
      // repeated without the rows beside them in the body
      if (inBody) merges = mergesOf([titles])
      for (let row = titles.start; row <= titles.end; row += 1) {
        rowTopPt.set(row, topPt)
        if (!lines.row(row)) continue
        headParts.push(bodyRow(row))
        repeatedHeightPt += printedRowHeightPt
        topPt += printedRowHeightPt
      }
      if (inBody) merges = mergesOf(parts)
    }

    const bodyParts: string[] = []
    const rowHeightsPt: number[] = []
    let titlesEnd = 0
    for (let row = area.startRow; row <= area.endRow; row += 1) {
      // Title rows already repeat via the table header.
      if (isTitle(row) && !inBody) continue
      rowTopPt.set(row, topPt)
      if (!lines.row(row)) continue
      bodyParts.push(bodyRow(row))
      rowHeightsPt.push(printedRowHeightPt)
      topPt += printedRowHeightPt
      if (isTitle(row)) titlesEnd = rowHeightsPt.length
    }
    const anchored = shownVisuals.filter(
      (visual) =>
        columnLeftPt[visual.fromColumn - area.startColumn] !== undefined &&
        rowTopPt.has(visual.fromRow),
    )
    if (repeated.length)
      widths.push({
        repeatedHeightPt: rowHeaderPt + repeated.reduce((sum, c) => sum + widthOf(c), 0),
        rowHeightsPt: bodyColumns.map(widthOf),
        titlesInBody: {
          from: bodyColumns.map((c) => staysTitle(c)).lastIndexOf(true) + 1,
          headPt: rowHeaderPt,
        },
        visualsPt: acrossSpans(
          anchored,
          (c) => columnLeftPt[c - area.startColumn]!,
          rowHeaderPt + titleColumns.reduce((sum, c) => sum + widthOf(c), 0),
        ),
      })
    const visualsPt = bodySpans(anchored, rowTopPt, repeatedHeightPt)
    const titlesInBody = inBody ? { from: titlesEnd, headPt } : undefined
    areaHeights.push({ repeatedHeightPt, rowHeightsPt, visualsPt, titlesInBody })
    const overlays = anchored.map((visual) =>
      visualOverlayHtml(visual, area.startColumn, columnLeftPt, rowTopPt),
    )

    const colgroup = `<colgroup>${headings ? `<col class="hd" style="width:${rowHeaderPt}pt">` : ''}${areaColumns
      .map(
        (c) =>
          `<col${isTitleColumn(c) ? ' class="hd"' : staysTitle(c) ? ' data-title-column' : ''}${breakMark(breakColumns.has(c))} style="width:${round(columnWidthsPt[c - area.startColumn]!)}pt">`,
      )
      .join('')}</colgroup>`
    // As wide as its columns: a fixed table never widens a column for its text.
    const tableWidthPt = rowHeaderPt + columnWidthsPt.reduce((total, width) => total + width, 0)
    tables.push(
      `<div class="area"><table style="width:${round(tableWidthPt)}pt">${colgroup}<thead>${headParts.join('')}</thead><tbody>${bodyParts.join('')}</tbody></table>${overlays.join('')}</div>`,
    )
  }
  if (tables.length === 0 && !options.emptyAllowed) throw new PrintError(t('appPrintNothing'))

  const html =
    `<!doctype html><html lang="${htmlLang(getLang())}"><head><meta charset="utf-8"><style>
* { box-sizing: border-box; }
body { margin: 0; font-family: Calibri, 'Helvetica Neue', Arial, ${printCjkFonts(getLang())}, sans-serif; }
table { border-collapse: collapse; table-layout: fixed; }
.area { position: relative; }
.area + .area { break-before: page; }
.pv { position: absolute; overflow: hidden; break-inside: avoid; }
.ov { position: absolute; top: 0; bottom: 0; overflow: hidden; }
.ov > div { position: absolute; top: 0; bottom: 0; display: flex; flex-direction: column; }
.xlsx-print-visual { display: block; width: 100%; height: 100%; }
thead { display: table-header-group; }
td, th { overflow: hidden; padding: 1pt 3pt; font-size: 11pt; vertical-align: bottom; }
th.hd { background: #f1f1f1; border: 0.5pt solid #b7b7b7; color: #444;
  font-size: 8.5pt; font-weight: 400; text-align: center; vertical-align: middle; }
</style>${visuals.css ? `<style>${visuals.css}</style>` : ''}</head><body>` +
    tables.join('') +
    `</body></html>`

  const now = new Date()
  const scale = options.chartSheet
    ? 1
    : computeScale(setup, pageSize, landscape, margins, maxContentWidthPt, areaHeights, widths)
  // Excel's "scale with document" (the default) shrinks the header/footer
  // text and pictures by the same factor as the sheet.
  const templateScale = setup.headerFooterScaleWithDoc ? scale : 1
  const templates = (pair: HeaderFooterPair, variant: PageVariant) => {
    const headerTemplate = pair.header
      ? buildHeaderFooterTemplate(
          pair.header,
          'header',
          margins,
          workbookName,
          sheetName,
          now,
          sectionPictures(pictures, 'header', variant),
          templateScale,
        )
      : undefined
    const footerTemplate = pair.footer
      ? buildHeaderFooterTemplate(
          pair.footer,
          'footer',
          margins,
          workbookName,
          sheetName,
          now,
          sectionPictures(pictures, 'footer', variant),
          templateScale,
        )
      : undefined
    return {
      ...(headerTemplate === undefined ? {} : { headerTemplate }),
      ...(footerTemplate === undefined ? {} : { footerTemplate }),
    }
  }
  return {
    fileName: `${workbookName.replace(/\.[^.]+$/, '')}.pdf`,
    html,
    horizontalCentered: setup.horizontalCentered,
    verticalCentered: setup.verticalCentered,
    overThenDown: setup.overThenDown,
    firstPageNumber: setup.firstPageNumber,
    landscape,
    pageSize,
    margins: { top: margins.top, bottom: margins.bottom, left: margins.left, right: margins.right },
    scale,
    ...templates(setup.printed ?? setup, 'odd'),
    ...(setup.firstPage === null ? {} : { firstPage: templates(setup.firstPage, 'first') }),
    ...(setup.evenPages === null ? {} : { evenPages: templates(setup.evenPages, 'even') }),
  }
}

/// Excel's fit-to-page only shrinks; an explicit scale applies as-is.
function computeScale(
  setup: EffectivePageSetup,
  pageSize: WorkbookExportPdfRequest['pageSize'],
  landscape: boolean,
  margins: { left: number; right: number; top: number; bottom: number },
  contentWidthPt: number,
  areas: readonly PrintAreaHeights[],
  widths: readonly PrintAreaHeights[],
): number {
  if (!setup.fitToPage) {
    return clamp(setup.scale / 100, MIN_PRINT_SCALE, MAX_PRINT_SCALE)
  }
  const { width: acrossIn, height: downIn } = paperInches(pageSize, landscape)
  return fitToPageScale({
    printableWidthPt: (acrossIn - margins.left - margins.right) * 72,
    printableHeightPt: (downIn - margins.top - margins.bottom) * 72,
    fitToWidth: setup.fitToWidth,
    fitToHeight: setup.fitToHeight,
    contentWidthPt,
    areas,
    widths,
  })
}

/// Whether a cell's text runs on into empty neighbours, as Excel draws it: unwrapped
/// text that is not a number and not fill.
function runsOnText(
  text: string,
  style: PrintCellStyle | null,
  data: PrintCellData | null,
  rawValue: unknown,
): boolean {
  return (
    text !== '' &&
    typeof rawValue !== 'number' &&
    style?.tb !== WRAP &&
    data?.custom?.horizontalAlignment !== 'fill'
  )
}

/// The used range with its last column moved right to cover the text that runs on past
/// it (docs/spec/editors.md, Sheets, Text running past the last column). Only a row's last
/// text cell can reach past the range; it starts at column A, so nothing runs on to its left.
function runOnArea(
  worksheet: PrintWorksheet,
  area: PrintArea,
  shown: ShownLines,
  pictures: readonly PrintCellPicture[],
): PrintArea {
  const columns = area.endColumn - area.startColumn + 1
  // too large to print anyway: the cell limit refuses it
  if (printedCells(area, shown) > MAX_PRINT_CELLS) return area
  const read = rowReader(worksheet, area)
  const merged = new Set<number>()
  for (const merge of worksheet.getMergedRanges()) {
    for (let r = merge.getRow(); r < merge.getRow() + merge.getHeight(); r += 1) merged.add(r)
  }
  const widthPx = (column: number) =>
    shown.column(column) ? finitePt(worksheet.getColumnWidth(column), 64) : 0
  let endColumn = area.endColumn
  for (let row = area.startRow; row <= area.endRow; row += 1) {
    // a merge in the row may cover the cells to the right: leave such rows alone
    if (merged.has(row) || !shown.row(row)) continue
    const { display: line, raw } = read(row)
    let column = columns - 1
    while (column >= 0 && (line[column] ?? '') === '') column -= 1
    if (column < 0) continue
    const at = area.startColumn + column
    // its text stops at a picture
    if (!shown.column(at) || pictures.some((p) => p.row === row && p.column > at)) continue
    const range = worksheet.getRange(row, at)
    const style = range.getCellStyleData()
    const data = range.getCellData()
    if (!runsOnText(line[column]!, style, data, raw[column])) continue
    // justify and distributed wrap; rotated text is not measured along the row
    if ((style?.ht ?? 0) > 3 || style?.tr?.a || style?.tr?.v) continue
    if (distributedStyleOf(style as IStyleData | null)) continue
    const align = horizontalAlign(style, raw[column])
    if (align === 'right') continue
    const textPx = textWidthPx(drawnText(line[column]!, style, data), style, data)
    const cellPx = widthPx(at)
    // the text's right end, from the cell's left edge (padding 3pt = 4px)
    let reach =
      align === 'center'
        ? cellPx / 2 + textPx / 2
        : 4 + Math.max(0, finitePt(style?.pd?.l ?? 0, 0)) + textPx
    reach -= cellPx
    for (let c = at + 1; c <= area.endColumn; c += 1) reach -= widthPx(c)
    let last = area.endColumn
    while (reach > 0.5 && last < MAX_COLUMN) {
      last += 1
      reach -= widthPx(last)
    }
    endColumn = Math.max(endColumn, last)
  }
  return { ...area, endColumn }
}

/// Excel's last column (XFD).
const MAX_COLUMN = 16383

/// The width of a cell's widest line in px, measured as the grid measures it
/// (`FontCache`), each rich-text run in its own font.
function textWidthPx(text: string, style: PrintCellStyle | null, data: PrintCellData | null) {
  const font = (extra?: PrintTextStyle | null) =>
    getFontStyleString({ ...style, ...extra } as IStyleData).fontString
  const pieces: { text: string; font: string }[] = []
  const body = data?.p?.body
  const stream = body?.dataStream?.replace(/\r?\n$/, '')
  if (body?.textRuns?.length && stream !== undefined) {
    let cursor = 0
    for (const run of [...body.textRuns].sort((a, b) => a.st - b.st)) {
      const start = Math.max(cursor, run.st)
      const end = Math.min(stream.length, run.ed)
      if (end <= start) continue
      pieces.push({ text: stream.slice(cursor, start), font: font() })
      pieces.push({ text: stream.slice(start, end), font: font(run.ts) })
      cursor = end
    }
    pieces.push({ text: stream.slice(cursor), font: font() })
  } else pieces.push({ text, font: font() })
  let widest = 0
  let line = 0
  for (const piece of pieces) {
    piece.text.split(/\r\n?|\n/).forEach((part, index) => {
      if (index > 0) line = 0
      line += part ? measureText(part, piece.font) : 0
      widest = Math.max(widest, line)
    })
  }
  return widest
}

/// A chart sheet's page: its chart (the first visual) scaled to the printable
/// area, keeping its shape, at the top left, as Excel prints a chart sheet. The
/// area is a one-cell table as tall as the chart, so the pages are cut as for cells.
function chartSheetArea(
  visuals: readonly PrintVisual[],
  printableWidthPt: number,
  printableHeightPt: number,
): { html: string; widthPt: number; heightPt: number } {
  const chart = visuals[0]
  const widthPx = Math.max(finitePt(chart?.widthPx ?? 1, 1), 1)
  const heightPx = Math.max(finitePt(chart?.heightPx ?? 1, 1), 1)
  // one CSS px is 0.75pt; a hair under the page height so it never spills onto a second page
  const fit = Math.min(
    printableWidthPt / (widthPx * 0.75),
    (printableHeightPt - 1) / (heightPx * 0.75),
  )
  const widthPt = round(widthPx * 0.75 * fit)
  const heightPt = round(heightPx * 0.75 * fit)
  const box = chart
    ? `<div class="pv" style="left:0pt;top:0pt;width:${widthPt}pt;height:${heightPt}pt">` +
      `<div style="width:${round(widthPx)}px;height:${round(heightPx)}px;transform:scale(${Math.round(fit * 10000) / 10000});transform-origin:0 0">` +
      `${chart.html}</div></div>`
    : ''
  return {
    html:
      `<div class="area"><table style="width:${widthPt}pt"><colgroup><col style="width:${widthPt}pt"></colgroup>` +
      `<thead></thead><tbody><tr style="height:${heightPt}pt"><td></td></tr></tbody></table>${box}</div>`,
    widthPt,
    heightPt,
  }
}

/// The snapshot at its anchor. Columns are laid out at px × 0.75 pt, which
/// is one CSS px per sheet px, so the clone keeps its px box inside a box of
/// the same size stated in pt.
function visualOverlayHtml(
  visual: PrintVisual,
  startColumn: number,
  columnLeftPt: readonly number[],
  rowTopPt: ReadonlyMap<number, number>,
): string {
  const left =
    (columnLeftPt[visual.fromColumn - startColumn] ?? 0) + finitePt(visual.offsetXPx, 0) * 0.75
  const top = (rowTopPt.get(visual.fromRow) ?? 0) + finitePt(visual.offsetYPx, 0) * 0.75
  const widthPx = finitePt(visual.widthPx, 1)
  const heightPx = finitePt(visual.heightPx, 1)
  const style = `left:${round(left)}pt;top:${round(top)}pt;width:${round(widthPx * 0.75)}pt;height:${round(heightPx * 0.75)}pt`
  const drawn = visual.drawn ?? { widthPx, heightPx }
  const inner =
    `width:${round(drawn.widthPx)}px;height:${round(drawn.heightPx)}px` +
    (visual.drawn
      ? `;transform:scale(${widthPx / drawn.widthPx},${heightPx / drawn.heightPx});transform-origin:0 0`
      : '')
  return `<div class="pv" style="${style}"><div style="${inner}">${visual.html}</div></div>`
}

function parseArea(area: string) {
  const match = /^\$?([A-Za-z]{1,3})\$?(\d{1,7}):\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(area)
  if (!match) throw new PrintError(t('appPrintBadArea', { area }))
  return {
    startRow: Number(match[2]) - 1,
    startColumn: columnIndex(match[1] ?? 'A'),
    endRow: Number(match[4]) - 1,
    endColumn: columnIndex(match[3] ?? 'A'),
  }
}

function parseTitleRows(titles: string): { start: number; end: number } {
  const match = /^(\d{1,7}):(\d{1,7})$/.exec(titles)
  if (!match) throw new PrintError(t('appPrintBadTitles', { titles }))
  const start = Number(match[1]) - 1
  const end = Number(match[2]) - 1
  if (end - start > 20) throw new PrintError(t('appPrintTitlesLimit'))
  return { start, end }
}

function cellDisplay(worksheet: PrintWorksheet, row: number, column: number): string {
  return worksheet.getRange(row, column, 1, 1).getDisplayValues()[0]?.[0] ?? ''
}

/// A plain value's lines join on one line where the cell does not wrap, as in the grid.
const drawnText = (text: string, style: PrintCellStyle | null, data: PrintCellData | null) =>
  data?.p || style?.tb === WRAP ? text : joinManualBreaks(text)

type Align = 'left' | 'center' | 'right'

/// Univer WrapStrategy.WRAP
const WRAP = 3

/// The cell's horizontal alignment; general aligns numbers right, booleans centre.
function horizontalAlign(style: PrintCellStyle | null, rawValue: unknown): Align {
  if (style?.ht === 1) return 'left'
  if (style?.ht === 2) return 'center'
  if (style?.ht === 3) return 'right'
  if (typeof rawValue === 'number') return 'right'
  if (typeof rawValue === 'boolean') return 'center'
  return 'left'
}

/// The cell padding in pt: 1pt 3pt, plus the indent on the side the text is aligned to.
function paddingCss(style: PrintCellStyle | null, align: Align): string {
  const indentPt = Math.max(0, finitePt(style?.pd?.l ?? 0, 0) * 0.75)
  const left = align === 'left' ? 3 + indentPt : 3
  const right = align === 'right' ? 3 + indentPt : 3
  return `padding:1pt ${round(right)}pt 1pt ${round(left)}pt`
}

function textCss(style: PrintTextStyle | PrintCellStyle | null | undefined): string[] {
  const rules: string[] = []
  if (style?.bl === 1) rules.push('font-weight:700')
  if (style?.it === 1) rules.push('font-style:italic')
  const decorations = [
    style?.ul?.s === 1 ? 'underline' : '',
    style?.st?.s === 1 ? 'line-through' : '',
  ].filter(Boolean)
  if (decorations.length > 0) rules.push(`text-decoration:${decorations.join(' ')}`)
  if (style?.ul?.s === 1 && style.ul.t === 10) rules.push('text-decoration-style:double')
  if (style?.fs) rules.push(`font-size:${round(style.fs)}pt`)
  // a font name comes straight from styles.xml; anything outside the whitelist could
  // close the style attribute and inject markup into the exported page
  const family = style?.ff?.replace(/[^\p{L}\p{N} \-_.]/gu, '')
  // fallbacks mirror the body stack: an uninstalled family (e.g. Aptos)
  // must not drop to the browser's serif default in the exported page
  if (family)
    rules.push(
      `font-family:'${family}',Calibri,'Helvetica Neue',Arial,${printCjkFonts(getLang())},sans-serif`,
    )
  if (style?.cl?.rgb) rules.push(`color:${cssColor(style.cl.rgb)}`)
  return rules
}

/// The cell's text: its rich-text runs when it has them, else the display string.
function cellContentHtml(text: string, data: PrintCellData | null): string {
  const body = data?.p?.body
  const runs = body?.textRuns
  if (!runs?.length || body?.dataStream === undefined) return escapeMarkup(text)
  // the document's text: \r is a paragraph break, the stream ends with \r\n
  const stream = body.dataStream.replace(/\r?\n$/, '').replace(/\r$/, '')
  if (stream.replace(/\r/g, '\n') !== text.replace(/\r\n?/g, '\n')) return escapeMarkup(text)
  const piece = (from: number, to: number) =>
    escapeMarkup(stream.slice(from, to).replace(/\r/g, '\n'))
  let out = ''
  let cursor = 0
  for (const run of [...runs].sort((a, b) => a.st - b.st)) {
    const start = Math.max(cursor, run.st)
    const end = Math.min(stream.length, run.ed)
    if (end <= start) continue
    out += piece(cursor, start)
    const rules = textCss(run.ts)
    if (run.ts?.va === 2 || run.ts?.va === 3) {
      rules.push(`vertical-align:${run.ts.va === 2 ? 'sub' : 'super'}`)
      rules.push(`font-size:${run.ts.fs ? `${round(run.ts.fs * 0.75)}pt` : '0.75em'}`)
    }
    out += rules.length
      ? `<span style="${rules.join(';')}">${piece(start, end)}</span>`
      : piece(start, end)
    cursor = end
  }
  return out + piece(cursor, stream.length)
}

/// The text's block on its line: text too long even for its neighbours is cut where
/// Excel cuts it (a right-aligned text loses its start, a centred one both ends).
const ALIGN_ITEMS: Record<Align, string> = {
  left: 'flex-start',
  center: 'center',
  right: 'flex-end',
}

/// Text that runs on into `leftPt` / `rightPt` of empty neighbours: a box over the
/// cell and those neighbours, clipped there (left-aligned text has no left run-on,
/// right-aligned none on the right). Centred text stays centred on its cell: the inner
/// box is as wide on both sides. The text is one block, so rich-text runs stay inline.
function runOnHtml(
  content: string,
  style: PrintCellStyle | null,
  align: Align,
  leftPt: number,
  rightPt: number,
): string {
  const justify = style?.vt === 1 ? 'flex-start' : style?.vt === 2 ? 'center' : 'flex-end'
  const wing = align === 'center' ? Math.max(leftPt, rightPt) : 0
  const inner =
    `left:${round(leftPt - wing)}pt;right:${round(rightPt - wing)}pt;` +
    `justify-content:${justify};align-items:${ALIGN_ITEMS[align]};` +
    (align === 'center' ? 'padding:1pt 3pt' : paddingCss(style, align))
  return (
    `<div class="ov" style="left:${round(-leftPt)}pt;right:${round(-rightPt)}pt">` +
    `<div style="${inner}"><span>${content}</span></div></div>`
  )
}

/// A distributed cell's lines and units, placed as the grid places them: each unit
/// is its own span, so the PDF text sits where the grid draws it.
function distributedHtml(
  text: string,
  style: PrintCellStyle | null,
  align: LineAlign,
  distributed: NonNullable<ReturnType<typeof distributedStyleOf>>,
  widthPt: number,
  heightPt: number,
): string {
  const { measure, lineHeight } = fontMeasure(
    getFontStyleString(style as IStyleData | null).fontString,
  )
  const indentPx = Math.max(0, finitePt(style?.pd?.l ?? 0, 0))
  const sidePx = 4 + indentPx
  const lines = layoutDistributed({
    text,
    width: widthPt / 0.75,
    height: heightPt / 0.75,
    inset: {
      left: align === 'right' ? 4 : sidePx,
      right: align === 'distributed' || align === 'right' ? sidePx : 4,
      top: 4 / 3,
      bottom: 4 / 3,
    },
    align,
    justifyLastLine: distributed.justifyLastLine,
    vertical: distributed.vertical,
    lineHeight,
    measure,
  })
  const spanCss = [...textCss(style), 'position:absolute', 'white-space:pre'].join(';')
  const spans = lines.flatMap((line) =>
    line.units.map(
      (unit) =>
        `<span class="dist" style="${spanCss};left:${round(unit.x * 0.75)}pt;` +
        `top:${round(line.top * 0.75)}pt;line-height:${round(lineHeight * 0.75)}pt">` +
        `${escapeMarkup(unit.text)}</span>`,
    ),
  )
  return (
    `<div style="position:relative;overflow:hidden;width:${round(widthPt)}pt;` +
    `height:${round(heightPt)}pt">${spans.join('')}</div>`
  )
}

function cellCss(style: PrintCellStyle | null, align: Align, gridlines: boolean): string {
  const rules = textCss(style)
  if (style?.bg?.rgb) rules.push(`background:${gradientCss(style.bg) ?? cssColor(style.bg.rgb)}`)
  rules.push(`text-align:${style?.ht === 4 ? 'justify' : align}`)
  rules.push(paddingCss(style, align))
  if (style?.vt === 1) rules.push('vertical-align:top')
  else if (style?.vt === 2) rules.push('vertical-align:middle')
  rules.push(style?.tb === 3 ? 'white-space:pre-wrap;word-break:break-word' : 'white-space:pre')
  const defaultBorder = gridlines ? '0.5pt solid #c0c0c0' : 'none'
  for (const [edge, css] of [
    ['t', 'top'],
    ['b', 'bottom'],
    ['l', 'left'],
    ['r', 'right'],
  ]) {
    const border = style?.bd?.[edge as 't' | 'b' | 'l' | 'r']
    rules.push(
      `border-${css}:${
        border
          ? `${printBorderWidthPt(border.s)}pt solid ${cssColor(border.cl?.rgb ?? '#000000')}`
          : defaultBorder
      }`,
    )
  }
  return rules.join(';')
}

function cssColor(rgb: string): string {
  return /^(#[0-9a-fA-F]{3,8}|rgba?\([\d ,.%]+\))$/.test(rgb) ? rgb : '#000'
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
