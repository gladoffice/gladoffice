// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Lays the active sheet out as print HTML from the live Univer model —
/// display strings (number formats applied), cell styles, merges, and the
/// sheet's effective page setup (print areas, repeated title rows, gridlines,
/// headings, header/footer). The main process turns the HTML into a PDF.

import { BorderStyleTypes, type IStyleData } from '@univerjs/core'
import { FontCache, getFontStyleString } from '@univerjs/engine-render'
import { htmlLang, type Lang } from '@gladoffice/i18n'
import { columnIndex, columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'

import type { WorkbookExportPdfRequest } from '../shared/desktop-api'
import type { HeaderFooterParts } from './edit-journal'
import {
  bodySpans,
  fitToPageScale,
  MAX_PRINT_SCALE,
  MIN_PRINT_SCALE,
  type PrintAreaHeights,
} from './print-scale'
import type { EffectivePageSetup, HeaderFooterPair, PrintMargins } from './print-settings'
import type { PrintVisual, PrintVisualSnapshot } from './print-visuals'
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

class PrintError extends Error {}

/// A `&G` picture resolved to bytes for the print templates.
export interface HeaderFooterPictureImage {
  readonly dataUrl: string
  readonly widthPt: number
  readonly heightPt: number
}

/// Pictures keyed by VML slot: L/C/R × H/F plus an EVEN or FIRST suffix for
/// the page variants (`LH`, `CFFIRST`, `RHEVEN`).
type HeaderFooterPictures = ReadonlyMap<string, HeaderFooterPictureImage>

/// Pictures for the three sections of one header or footer.
interface SectionPictures {
  readonly left?: HeaderFooterPictureImage | undefined
  readonly center?: HeaderFooterPictureImage | undefined
  readonly right?: HeaderFooterPictureImage | undefined
}

type PageVariant = 'odd' | 'even' | 'first'

/// Chromium lays the print body out with Calibri 11pt unless the cell says
/// otherwise; a text row is at least one line plus the cell padding tall,
/// which can exceed Excel's saved row height by a point or so — the
/// fit-to-page pagination must count the printed height, not the saved one.
const LINE_HEIGHT_FACTOR = 1.25
const CELL_VERTICAL_PADDING_PT = 2
const DEFAULT_FONT_SIZE_PT = 11
/// The row/column heading strip (8.5pt text, padding, border).
const HEADING_ROW_HEIGHT_PT = 14

/** UI-language CJK fallback for the print stack (mirrors the :lang() variables in styles.css) */
function printCjkFonts(lang: Lang): string {
  switch (lang) {
    case 'ja':
      return "'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic UI', 'Yu Gothic', 'Meiryo'"
    case 'ko':
      return "'Apple SD Gothic Neo', 'Malgun Gothic'"
    case 'zh-TW':
      return "'PingFang TC', 'Microsoft JhengHei'"
    default:
      return "'PingFang SC'"
  }
}

const MAX_PRINT_CELLS = 50_000

/**
 * Univer dimension boundary: a corrupt workbook can report NaN/negative
 * widths/heights, which previously flowed into colgroup styles, left/top
 * accumulators, and scale math as NaNpt. Clamp to a finite positive value.
 */
function finitePt(value: number, fallback: number): number {
  if (!Number.isFinite(value) || value < 0) return fallback
  return Math.min(value, 100000)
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
    getValues(): unknown[][]
  }
  getRange(
    row: number,
    column: number,
  ): { getCellStyleData(): PrintCellStyle | null; getCellData(): PrintCellData | null }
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

/// OOXML paper-size code → Electron pageSize (custom sizes in inches; ECMA-376 §18.3.1.70).
const PAPER_SIZES: Record<number, WorkbookExportPdfRequest['pageSize']> = {
  1: 'Letter',
  2: 'Letter',
  3: 'Tabloid',
  4: { width: 17, height: 11 },
  5: 'Legal',
  6: { width: 5.5, height: 8.5 },
  7: { width: 7.25, height: 10.5 },
  8: 'A3',
  9: 'A4',
  10: 'A4',
  11: 'A5',
  12: { width: 9.84, height: 13.9 },
  13: { width: 7.17, height: 10.12 },
  14: { width: 8.5, height: 13 },
  15: { width: 8.46, height: 10.83 },
  16: { width: 10, height: 14 },
  18: 'Letter',
}

const PAPER_WIDTH_INCHES: Record<string, number> = {
  Letter: 8.5,
  Tabloid: 11,
  Legal: 8.5,
  A3: 11.69,
  A4: 8.27,
  A5: 5.83,
}

export function buildSheetPrintPayload(
  worksheet: PrintWorksheet,
  setup: EffectivePageSetup,
  fileName: string,
  sheetName: string,
  pictures: HeaderFooterPictures = new Map(),
  visuals: PrintVisualSnapshot = { visuals: [], css: '' },
  options: { readonly chartSheet?: boolean } = {},
): WorkbookExportPdfRequest {
  const margins = setup.margins
  const pageSize = PAPER_SIZES[setup.paperSize] ?? 'A4'
  const landscape = setup.orientation === 'landscape'
  // A chart sheet has no cells: its chart prints alone, as large as the page allows.
  const areas = options.chartSheet
    ? []
    : setup.printAreas.length > 0
      ? setup.printAreas.map(parseArea)
      : [runOnArea(worksheet, usedArea(worksheet, visuals.visuals))]
  const titles = setup.printTitles ? parseTitleRows(setup.printTitles) : null
  const headings = setup.printHeadings
  const gridlines = setup.printGridlines
  const rowHeaderPt = headings ? 24 : 0

  let totalCells = 0
  for (const area of areas) {
    const rows = area.endRow - area.startRow + 1
    const columns = area.endColumn - area.startColumn + 1
    if (rows < 1 || columns < 1) throw new PrintError(t('appPrintNothing'))
    totalCells += rows * columns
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
  for (const area of areas) {
    const rows = area.endRow - area.startRow + 1
    const columns = area.endColumn - area.startColumn + 1
    const grid = worksheet.getRange(area.startRow, area.startColumn, rows, columns)
    const display = grid.getDisplayValues()
    const raw = grid.getValues()
    const merges = mergeMaps(worksheet, area)
    const columnWidthsPt = Array.from(
      { length: columns },
      (_, offset) => finitePt(worksheet.getColumnWidth(area.startColumn + offset), 64) * 0.75,
    )
    maxContentWidthPt = Math.max(
      maxContentWidthPt,
      rowHeaderPt + columnWidthsPt.reduce((total, width) => total + width, 0),
    )

    // The width of the empty cells next to (row, column) on one side, up to the
    // first cell with content, a merge, or the area's edge.
    const textAt = (row: number, column: number) =>
      row >= area.startRow && row <= area.endRow
        ? (display[row - area.startRow]?.[column - area.startColumn] ?? '')
        : cellDisplay(worksheet, row, column)
    const freeWidthPt = (row: number, column: number, step: 1 | -1): number => {
      let width = 0
      for (let c = column + step; c >= area.startColumn && c <= area.endColumn; c += step) {
        const key = `${row}:${c}`
        if (merges.covered.has(key) || merges.anchors.has(key) || textAt(row, c) !== '') break
        width += columnWidthsPt[c - area.startColumn] ?? 0
      }
      return width
    }

    // Left edge of each area column and top of each printed row, for the
    // floating visuals anchored in this area.
    const columnLeftPt: number[] = []
    let leftPt = rowHeaderPt
    for (const width of columnWidthsPt) {
      columnLeftPt.push(leftPt)
      leftPt += width
    }
    const rowTopPt = new Map<number, number>()
    let topPt = headings ? HEADING_ROW_HEIGHT_PT : 0

    // Printed height of the row just laid out by bodyRow (saved height, or
    // taller when a cell's text line does not fit it).
    let printedRowHeightPt = 0
    const bodyRow = (row: number): string => {
      const cells: string[] = []
      let textHeightPt = 0
      if (headings) {
        cells.push(`<th class="hd">${row + 1}</th>`)
      }
      for (let column = area.startColumn; column <= area.endColumn; column += 1) {
        const key = `${row}:${column}`
        if (merges.covered.has(key)) continue
        const anchor = merges.anchors.get(key)
        const span = anchor
          ? ` rowspan="${Math.min(anchor.rows, area.endRow - row + 1)}"` +
            ` colspan="${Math.min(anchor.columns, area.endColumn - column + 1)}"`
          : ''
        const inArea = row >= area.startRow && row <= area.endRow
        const text = inArea
          ? (display[row - area.startRow]?.[column - area.startColumn] ?? '')
          : cellDisplay(worksheet, row, column)
        const rawValue = inArea ? raw[row - area.startRow]?.[column - area.startColumn] : undefined
        const range = worksheet.getRange(row, column)
        const style = range.getCellStyleData()
        if (text !== '' && !anchor) {
          textHeightPt = Math.max(
            textHeightPt,
            (style?.fs ?? DEFAULT_FONT_SIZE_PT) * LINE_HEIGHT_FACTOR + CELL_VERTICAL_PADDING_PT,
          )
        }
        const data = range.getCellData()
        const fill = data?.custom?.horizontalAlignment === 'fill'
        const kind = style?.ul?.s === 1 && data?.custom?.accountingUnderline
        const shown = fill
          ? repeatCellText(
              text,
              getFontStyleString(style as IStyleData | null).fontString,
              (columnWidthsPt[column - area.startColumn] ?? 0) / 0.75 - 4,
            )
          : text
        const content = kind
          ? `<span style="display:block;border-bottom:${kind === 'doubleAccounting' ? '3px double' : '1px solid'} currentColor">${cellContentHtml(shown, data)}</span>`
          : cellContentHtml(shown, data)
        const align = horizontalAlign(style, rawValue)
        const distributed =
          text !== '' && !style?.tr ? distributedStyleOf(style as IStyleData | null) : null
        if (distributed) {
          // the grid's layout, placed unit by unit (distributed-align.ts)
          let widthPt = 0
          for (let c = column; c < column + (anchor?.columns ?? 1); c += 1) {
            widthPt += columnWidthsPt[c - area.startColumn] ?? 0
          }
          let heightPt = 0
          for (let r = row; r < row + (anchor?.rows ?? 1); r += 1) {
            heightPt += Math.max(finitePt(worksheet.getRowHeight(r), 20) * 0.75, 10)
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
      const heightPt = Math.max(finitePt(worksheet.getRowHeight(row), 20) * 0.75, 10)
      printedRowHeightPt = Math.max(heightPt, textHeightPt)
      return `<tr style="height:${round(heightPt)}pt">${cells.join('')}</tr>`
    }

    const headParts: string[] = []
    let repeatedHeightPt = headings ? HEADING_ROW_HEIGHT_PT : 0
    if (headings) {
      const letters = Array.from(
        { length: columns },
        (_, offset) => `<th class="hd">${columnLabel(area.startColumn + offset)}</th>`,
      )
      headParts.push(`<tr><th class="hd"></th>${letters.join('')}</tr>`)
    }
    if (titles) {
      for (let row = titles.start; row <= titles.end; row += 1) {
        headParts.push(bodyRow(row))
        repeatedHeightPt += printedRowHeightPt
        rowTopPt.set(row, topPt)
        topPt += printedRowHeightPt
      }
    }

    const bodyParts: string[] = []
    const rowHeightsPt: number[] = []
    for (let row = area.startRow; row <= area.endRow; row += 1) {
      // Title rows already repeat via the table header.
      if (titles && row >= titles.start && row <= titles.end) continue
      bodyParts.push(bodyRow(row))
      rowHeightsPt.push(printedRowHeightPt)
      rowTopPt.set(row, topPt)
      topPt += printedRowHeightPt
    }
    const anchored = visuals.visuals.filter(
      (visual) =>
        visual.fromColumn >= area.startColumn &&
        visual.fromColumn <= area.endColumn &&
        rowTopPt.has(visual.fromRow),
    )
    const visualsPt = bodySpans(anchored, rowTopPt, repeatedHeightPt)
    areaHeights.push({ repeatedHeightPt, rowHeightsPt, visualsPt })
    const overlays = anchored.map((visual) =>
      visualOverlayHtml(visual, area.startColumn, columnLeftPt, rowTopPt),
    )

    const colgroup = `<colgroup>${headings ? `<col class="hd" style="width:${rowHeaderPt}pt">` : ''}${columnWidthsPt
      .map((width) => `<col style="width:${round(width)}pt">`)
      .join('')}</colgroup>`
    // As wide as its columns: a fixed table never widens a column for its text.
    const tableWidthPt = rowHeaderPt + columnWidthsPt.reduce((total, width) => total + width, 0)
    tables.push(
      `<div class="area"><table style="width:${round(tableWidthPt)}pt">${colgroup}<thead>${headParts.join('')}</thead><tbody>${bodyParts.join('')}</tbody></table>${overlays.join('')}</div>`,
    )
  }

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
  const baseName = fileName.replace(/\.pdf$/, '')
  const scale = options.chartSheet
    ? 1
    : computeScale(setup, pageSize, landscape, margins, maxContentWidthPt, areaHeights)
  // Excel's "scale with document" (the default) shrinks the header/footer
  // text and pictures by the same factor as the sheet.
  const templateScale = setup.headerFooterScaleWithDoc ? scale : 1
  const templates = (pair: HeaderFooterPair, variant: PageVariant) => {
    const headerTemplate = pair.header
      ? buildHeaderFooterTemplate(
          pair.header,
          'header',
          margins,
          baseName,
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
          baseName,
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
    fileName,
    html,
    landscape,
    pageSize,
    margins: { top: margins.top, bottom: margins.bottom, left: margins.left, right: margins.right },
    scale,
    ...templates({ header: setup.header, footer: setup.footer }, 'odd'),
    ...(setup.firstPage === null ? {} : { firstPage: templates(setup.firstPage, 'first') }),
    ...(setup.evenPages === null ? {} : { evenPages: templates(setup.evenPages, 'even') }),
  }
}

/// The `&G` pictures of one header or footer's three sections, for one page
/// variant (VML slot ids: LH/CH/RH, LF/CF/RF, plus EVEN/FIRST).
export function sectionPictures(
  pictures: HeaderFooterPictures,
  kind: 'header' | 'footer',
  variant: PageVariant,
): SectionPictures {
  const suffix = variant === 'odd' ? '' : variant.toUpperCase()
  const slot = (section: 'L' | 'C' | 'R') =>
    pictures.get(`${section}${kind === 'header' ? 'H' : 'F'}${suffix}`)
  const left = slot('L')
  const center = slot('C')
  const right = slot('R')
  return {
    ...(left === undefined ? {} : { left }),
    ...(center === undefined ? {} : { center }),
    ...(right === undefined ? {} : { right }),
  }
}

/// Header/footer text size before scaleWithDoc applies.
const HEADER_FOOTER_FONT_SIZE_PT = 9

/// One left/center/right header or footer as a Chromium print template
/// (rendered in the page's margin box; undefined when the parts are empty).
/// `scale` is the print scale the text and pictures follow (1 when the
/// header/footer keeps its size).
function buildHeaderFooterTemplate(
  parts: HeaderFooterParts,
  kind: 'header' | 'footer',
  margins: PrintMargins,
  fileName: string,
  sheetName: string,
  now: Date,
  pictures: SectionPictures = {},
  scale = 1,
): string | undefined {
  const sections = [parts.left ?? '', parts.center ?? '', parts.right ?? '']
  if (sections.every((text) => text === '')) return undefined
  const sectionPicture = [pictures.left, pictures.center, pictures.right]
  const rendered = sections.map((text, index) =>
    renderHeaderFooterHtml(text, fileName, sheetName, now, sectionPicture[index], scale),
  )
  const fontSizePt = round(HEADER_FOOTER_FONT_SIZE_PT * scale)
  // Excel offsets the header/footer from the paper edge by its own margin.
  const offset =
    kind === 'header'
      ? `padding-top:${round(margins.header)}in`
      : `padding-bottom:${round(margins.footer)}in`
  // Equal thirds like Excel's sections; an oversized picture or unbreakable
  // text overflows its neighbours instead of squeezing them.
  const spanStyle = 'flex:1;min-width:0;white-space:pre-wrap'
  // Chromium's template document is content-box; without an inline
  // border-box the width:100% + side padding overflows the page and
  // shifts/clips the sections.
  return (
    `<div style="box-sizing:border-box;display:flex;width:100%;font-size:${fontSizePt}pt;color:#000;` +
    `font-family:Calibri,'Helvetica Neue',Arial,sans-serif;` +
    `padding-left:${round(margins.left)}in;padding-right:${round(margins.right)}in;${offset}">` +
    `<span style="${spanStyle}">${rendered[0]}</span>` +
    `<span style="${spanStyle};text-align:center">${rendered[1]}</span>` +
    `<span style="${spanStyle};text-align:right">${rendered[2]}</span></div>`
  )
}

/// Field codes → template HTML: &P/&N become Chromium's live pageNumber/
/// totalPages spans, static codes (&D &T &F &A, && literal) resolve now,
/// &G becomes the section's picture (nothing when the slot has none, like
/// Excel), everything else is HTML-escaped verbatim.
export function renderHeaderFooterHtml(
  text: string,
  fileName: string,
  sheetName: string,
  now: Date,
  picture?: HeaderFooterPictureImage,
  scale = 1,
): string {
  let html = ''
  let literal = ''
  const flush = (): void => {
    html += escapeMarkup(literal)
    literal = ''
  }
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] ?? ''
    if (character !== '&') {
      literal += character
      continue
    }
    const code = text[index + 1]
    if (code === undefined) {
      literal += '&'
      break
    }
    index += 1
    switch (code) {
      case '&':
        literal += '&'
        break
      case 'P':
        flush()
        html += '<span class="pageNumber"></span>'
        break
      case 'N':
        flush()
        html += '<span class="totalPages"></span>'
        break
      case 'D':
        literal += now.toLocaleDateString()
        break
      case 'T':
        literal += now.toLocaleTimeString()
        break
      case 'F':
        literal += fileName
        break
      case 'A':
        literal += sheetName
        break
      case 'G':
        if (picture) {
          flush()
          html += pictureHtml(picture, scale)
        }
        break
      default:
        literal += `&${code}`
    }
  }
  flush()
  return html
}

/// The picture at its declared size times the print scale (points → CSS px
/// at 96/72). The data URL is built from a validated media type and base64
/// payload; escaping it anyway keeps the attribute closed no matter what.
function pictureHtml(picture: HeaderFooterPictureImage, scale: number): string {
  const width = round((picture.widthPt * scale * 96) / 72)
  const height = round((picture.heightPt * scale * 96) / 72)
  return (
    `<img src="${escapeMarkup(picture.dataUrl)}" ` +
    `style="width:${width}px;height:${height}px;vertical-align:bottom">`
  )
}

/// Excel's fit-to-page only shrinks; an explicit scale applies as-is.
function computeScale(
  setup: EffectivePageSetup,
  pageSize: WorkbookExportPdfRequest['pageSize'],
  landscape: boolean,
  margins: { left: number; right: number; top: number; bottom: number },
  contentWidthPt: number,
  areas: readonly PrintAreaHeights[],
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
  })
}

/// The sheet of paper as it prints, in inches (landscape turns it).
export function paperInches(
  pageSize: WorkbookExportPdfRequest['pageSize'],
  landscape: boolean,
): { width: number; height: number } {
  const [width, height] =
    typeof pageSize === 'string'
      ? [PAPER_WIDTH_INCHES[pageSize] ?? 8.27, paperHeightInches(pageSize)]
      : [pageSize.width, pageSize.height]
  return landscape ? { width: height, height: width } : { width, height }
}

function paperHeightInches(name: string): number {
  const heights: Record<string, number> = {
    Letter: 11,
    Tabloid: 17,
    Legal: 14,
    A3: 16.54,
    A4: 11.69,
    A5: 8.27,
  }
  return heights[name] ?? 11.69
}

/// Excel's default print range covers the cells and the drawings over them.
function usedArea(worksheet: PrintWorksheet, visuals: readonly PrintVisual[]) {
  return {
    startRow: 0,
    startColumn: 0,
    endRow: Math.max(worksheet.getLastRow(), 0, ...visuals.map((visual) => visual.toRow)),
    endColumn: Math.max(
      worksheet.getLastColumn(),
      0,
      ...visuals.map((visual) => visualEndColumn(worksheet, visual)),
    ),
  }
}

/// The last column a visual covers. An anchor that ends where a column starts names that
/// column, which holds nothing of it: counted, it could print as a blank page across.
function visualEndColumn(worksheet: PrintWorksheet, visual: PrintVisual): number {
  let reach = finitePt(visual.offsetXPx, 0) + finitePt(visual.widthPx, 1)
  let column = visual.fromColumn
  while (column < visual.toColumn) {
    const width = finitePt(worksheet.getColumnWidth(column), 64)
    if (reach <= width + 0.5) break
    reach -= width
    column += 1
  }
  return column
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
function runOnArea(worksheet: PrintWorksheet, area: ReturnType<typeof usedArea>) {
  const rows = area.endRow - area.startRow + 1
  const columns = area.endColumn - area.startColumn + 1
  // too large to print anyway: the cell limit refuses it
  if (rows * columns > MAX_PRINT_CELLS) return area
  const grid = worksheet.getRange(area.startRow, area.startColumn, rows, columns)
  const display = grid.getDisplayValues()
  const raw = grid.getValues()
  const merged = new Set<number>()
  for (const merge of worksheet.getMergedRanges()) {
    for (let r = merge.getRow(); r < merge.getRow() + merge.getHeight(); r += 1) merged.add(r)
  }
  const widthPx = (column: number) => finitePt(worksheet.getColumnWidth(column), 64)
  let endColumn = area.endColumn
  for (let offset = 0; offset < rows; offset += 1) {
    const row = area.startRow + offset
    // a merge in the row may cover the cells to the right: leave such rows alone
    if (merged.has(row)) continue
    const line = display[offset] ?? []
    let column = columns - 1
    while (column >= 0 && (line[column] ?? '') === '') column -= 1
    if (column < 0) continue
    const at = area.startColumn + column
    const range = worksheet.getRange(row, at)
    const style = range.getCellStyleData()
    const data = range.getCellData()
    if (!runsOnText(line[column]!, style, data, raw[offset]?.[column])) continue
    // justify and distributed wrap; rotated text is not measured along the row
    if ((style?.ht ?? 0) > 3 || style?.tr?.a || style?.tr?.v) continue
    if (distributedStyleOf(style as IStyleData | null)) continue
    const align = horizontalAlign(style, raw[offset]?.[column])
    if (align === 'right') continue
    const textPx = textWidthPx(line[column]!, style, data)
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

/// FontCache measures on a canvas; without a document (Node) there is nothing to measure.
function measureText(text: string, font: string): number {
  try {
    return FontCache.getMeasureText(text, font).width
  } catch {
    return 0
  }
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
  const inner = `width:${round(widthPx)}px;height:${round(heightPx)}px`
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

function mergeMaps(
  worksheet: PrintWorksheet,
  area: { startRow: number; endRow: number; startColumn: number; endColumn: number },
) {
  const anchors = new Map<string, { rows: number; columns: number }>()
  const covered = new Set<string>()
  for (const merge of worksheet.getMergedRanges()) {
    const row = merge.getRow()
    const column = merge.getColumn()
    if (row > area.endRow || column > area.endColumn) continue
    if (row + merge.getHeight() - 1 < area.startRow) continue
    if (column + merge.getWidth() - 1 < area.startColumn) continue
    anchors.set(`${row}:${column}`, { rows: merge.getHeight(), columns: merge.getWidth() })
    for (let r = row; r < row + merge.getHeight(); r += 1) {
      for (let c = column; c < column + merge.getWidth(); c += 1) {
        if (r !== row || c !== column) covered.add(`${r}:${c}`)
      }
    }
  }
  return { anchors, covered }
}

function cellDisplay(worksheet: PrintWorksheet, row: number, column: number): string {
  return worksheet.getRange(row, column, 1, 1).getDisplayValues()[0]?.[0] ?? ''
}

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
  if (style?.bg?.rgb) rules.push(`background:${cssColor(style.bg.rgb)}`)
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

function round(value: number): number {
  return Math.round(value * 100) / 100
}
