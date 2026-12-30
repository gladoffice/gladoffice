// SPDX-License-Identifier: Apache-2.0
// The print layout's cells (src/renderer/print-html.ts; docs/spec/editors.md, Sheets,
// Formats and output): exact column widths, text running on into empty neighbours,
// alignment and indent, and rich-text runs; checked on fake sheets and on the cells of
// fixtures/sheets/02 and 03 as the engine opens them.
import fs from 'node:fs'
import path from 'node:path'
import { JSDOM } from 'jsdom'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import {
  ConfigService,
  ContextService,
  DataValidationRenderMode,
  InterceptorEffectEnum,
  LocaleService,
  Styles,
  Worksheet,
  WrapStrategy,
  type ICellData,
  type Injector,
} from '@univerjs/core'
import { Font, FontCache, SpreadsheetSkeleton } from '@univerjs/engine-render'
import { INTERCEPTOR_POINT, SheetInterceptorService } from '@univerjs/sheets'
import { installLongTextRender } from '../src/renderer/long-text-render'
import { installInvalidDataMarkerSuppression } from '../src/renderer/data-validation-marker'
import { parityWorkbook } from './parity-workbook'

import { buildSheetPrintPayload, type PrintWorksheet } from '../src/renderer/print-html'
import type { EffectivePageSetup } from '../src/renderer/print-settings'
import {
  cellFontTextStyle,
  characterWidthToPixels,
  patchWorksheetRangeInner,
  toUniverDvRule,
  toRichTextDocument,
  toUniverStyle,
} from '../src/renderer/univer-sync'
import { workbookMetadata } from '../src/web/bridge'
import type { WorkbookFile } from '../src/shared/desktop-api'
import { nodeWorker } from './helpers/node-worker'

interface FakeCell {
  text: string
  value?: unknown
  /** what the cell holds, where that is not `value` alone */
  model?: Record<string, unknown>
  style?: Record<string, unknown> | null
  data?: Record<string, unknown> | null
}

/** A sheet of `cells` (row → column → cell) with the given column widths in px. */
function sheet(cells: FakeCell[][], widthsPx: number[], heightsPx: number[] = []): PrintWorksheet {
  const at = (row: number, column: number) => cells[row]?.[column]
  return {
    getLastRow: () => cells.length - 1,
    getLastColumn: () => widthsPx.length - 1,
    getRowHeight: (row) => heightsPx[row] ?? 20,
    getColumnWidth: (column) => widthsPx[column] ?? 64,
    getMergedRanges: () => [],
    getRange: ((row: number, column: number, numRows: number = 1, numColumns: number = 1) => {
      const grid = (pick: (cell: FakeCell | undefined) => unknown) =>
        Array.from({ length: numRows }, (_, r) =>
          Array.from({ length: numColumns }, (_, c) => pick(at(row + r, column + c))),
        )
      return {
        getDisplayValues: () => grid((cell) => cell?.text ?? '') as string[][],
        getCellDatas: () =>
          grid((cell) => ({ v: cell?.value ?? cell?.text, ...cell?.model })) as object[][],
        getCellStyleData: () => at(row, column)?.style ?? null,
        getCellData: () => at(row, column)?.data ?? null,
      }
    }) as PrintWorksheet['getRange'],
  }
}

function setup(overrides: Partial<EffectivePageSetup> = {}): EffectivePageSetup {
  return {
    orientation: 'portrait',
    paperSize: 9,
    scale: 100,
    fitToWidth: 0,
    fitToHeight: 0,
    fitToPage: false,
    margins: { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 },
    printGridlines: false,
    printHeadings: false,
    printAreas: [],
    printTitles: null,
    header: null,
    footer: null,
    firstPage: null,
    evenPages: null,
    headerFooterScaleWithDoc: true,
    headerFooterPictures: [],
    ...overrides,
  }
}

function layout(worksheet: PrintWorksheet, overrides: Partial<EffectivePageSetup> = {}) {
  const { html } = buildSheetPrintPayload(worksheet, setup(overrides), 'Book.pdf', 'S1')
  return new JSDOM(html).window.document
}

/** the printed cells of a row, in column order (no merges in these sheets) */
const rowCells = (doc: Document, row: number) =>
  Array.from(doc.querySelectorAll('tbody > tr')[row]?.querySelectorAll('td') ?? [])

/** the box a run-on text is drawn in: its left and right offsets from the cell, in pt */
function runOn(cell: Element | undefined): { left: number; right: number } | null {
  const box = cell?.querySelector<HTMLElement>('.ov')
  if (!box) return null
  return { left: 0 - parseFloat(box.style.left), right: 0 - parseFloat(box.style.right) }
}

const pt = (px: number) => Math.round(px * 0.75 * 100) / 100

describe('print cells', () => {
  it('a print range over 50,000 cells is refused with its cell count', () => {
    // 1,000 rows × 51 columns: 51,000 cells, one row of text at the end
    const rows: FakeCell[][] = Array.from({ length: 1000 }, () => [])
    rows[999] = [{ text: 'last' }]
    const big = sheet(
      rows,
      Array.from({ length: 51 }, () => 64),
    )
    expect(() => layout(big)).toThrow(/51,000 cells.*50,000/)
    // a print area within the limit lays out
    expect(
      layout(big, { printAreas: ['AX999:AY1000'] }).querySelectorAll('tbody > tr'),
    ).toHaveLength(2)
  })
  it('the print table is exactly as wide as its columns', () => {
    const doc = layout(
      sheet([[{ text: 'a very long label that is wider than its column' }]], [80, 120, 60]),
    )
    const table = doc.querySelector('table')!
    expect(table.style.width).toBe(`${pt(80 + 120 + 60)}pt`)
    expect(Array.from(doc.querySelectorAll('col'), (col) => col.style.width)).toEqual([
      `${pt(80)}pt`,
      `${pt(120)}pt`,
      `${pt(60)}pt`,
    ])
  })

  it('unwrapped text runs on into empty neighbours and stops at content', () => {
    const long = 'Text without wrap overflows into empty neighbouring cells'
    const doc = layout(
      sheet(
        [
          [{ text: long }, { text: '' }, { text: '' }, { text: 'x' }],
          [{ text: '' }, { text: '' }, { text: '' }, { text: 'right side', style: { ht: 3 } }],
          [{ text: '' }, { text: 'centred', style: { ht: 2 } }, { text: '' }, { text: '' }],
          [
            { text: '12345678901234', value: 12345678901234 },
            { text: '' },
            { text: '' },
            { text: '' },
          ],
          [{ text: long, style: { tb: 3 } }, { text: '' }, { text: '' }, { text: '' }],
          [{ text: 'l1\nl2' }, { text: 'l1\nl2', style: { tb: 3 } }, { text: '' }, { text: '' }],
        ],
        [40, 50, 60, 70],
      ),
    )
    expect(runOn(rowCells(doc, 0)[0])).toEqual({ left: 0, right: pt(50 + 60) })
    expect(rowCells(doc, 0)[0]!.textContent).toBe(long)
    expect(runOn(rowCells(doc, 1)[3])).toEqual({ left: pt(40 + 50 + 60), right: 0 })
    // centred text runs on both ways, as far as each side is free
    expect(runOn(rowCells(doc, 2)[1])).toEqual({ left: pt(40), right: pt(60 + 70) })
    // numbers and wrapped text stay in their cell
    expect(runOn(rowCells(doc, 3)[0])).toBeNull()
    expect(runOn(rowCells(doc, 4)[0])).toBeNull()
    // line breaks show only where the cell wraps
    expect(rowCells(doc, 5)[0]!.textContent).toBe('l1l2')
    expect(rowCells(doc, 5)[1]!.textContent).toBe('l1\nl2')
  })

  it('a formatted number, date or result stands on the right, a formula shown in its cell on the left', () => {
    const cells = [
      { text: '1,234.50', value: 1234.5 },
      { text: '12.50%', model: { v: 0.125, t: 2 } },
      { text: '3/4/2025', model: { v: 45720, t: 2, f: '=A1' } },
      { text: 'TRUE', model: { v: 1, t: 3 } },
      { text: '007', model: { v: '007', t: 4 } },
      { text: '=1+1', model: { v: 2, t: 2, f: '=1+1' } },
    ]
    const { html } = buildSheetPrintPayload(
      sheet(
        [cells],
        cells.map(() => 64),
      ),
      setup(),
      'B',
      'S',
    )
    const aligned = [...html.matchAll(/<td[^>]*text-align:(\w+)/g)].map((match) => match[1])
    expect(aligned).toEqual(['right', 'right', 'right', 'center', 'left', 'left'])
  })

  it('right-aligned and indented cells keep their alignment and padding', () => {
    const doc = layout(
      sheet(
        [
          [{ text: 'Aligned text', style: { ht: 3 } }],
          [{ text: 'Cash', style: { pd: { l: 16 } } }],
          [{ text: '1,234.50', value: 1234.5, style: { ht: 3, pd: { l: 16 } } }],
        ],
        [200],
      ),
    )
    const [right] = rowCells(doc, 0)
    expect(right!.style.textAlign).toBe('right')
    expect(right!.textContent).toBe('Aligned text')
    const [indented] = rowCells(doc, 1)
    expect(indented!.style.paddingLeft).toBe('15pt')
    const [number] = rowCells(doc, 2)
    expect(number!.style.textAlign).toBe('right')
    expect(number!.style.paddingRight).toBe('15pt')
  })

  it('whole-cell font effects print with shifted baselines and double accounting lines', () => {
    const base = {
      bold: false,
      italic: false,
      underline: false,
      strikethrough: false,
      wrapText: false,
      diagonalUp: false,
      diagonalDown: false,
      fontSize: 11,
    }
    const styles = [
      { ...base, vertAlign: 'superscript' },
      { ...base, vertAlign: 'subscript' },
      { ...base, underline: true, underlineStyle: 'double' },
      { ...base, underline: true, underlineStyle: 'doubleAccounting' },
    ] as Parameters<typeof toUniverStyle>[0][]
    const doc = layout(
      sheet(
        styles.map((style) => [
          {
            text: 'Cash',
            style: toUniverStyle(style) as Record<string, unknown>,
            data: style.vertAlign
              ? { p: toRichTextDocument('Cash', [], cellFontTextStyle(style)) }
              : {
                  custom: {
                    accountingUnderline: style.underlineStyle?.endsWith('Accounting')
                      ? style.underlineStyle
                      : undefined,
                  },
                },
          },
        ]),
        [200],
      ),
    )
    expect(rowCells(doc, 0)[0]!.querySelector('span')!.style.verticalAlign).toBe('super')
    expect(rowCells(doc, 1)[0]!.querySelector('span')!.style.verticalAlign).toBe('sub')
    expect((rowCells(doc, 2)[0] as HTMLElement).style.textDecorationStyle).toBe('double')
    const accounting = rowCells(doc, 3)[0]!.querySelector('span')!
    expect(accounting.style.borderBottomStyle).toBe('double')
    expect(accounting.style.borderBottomWidth).toBe('3px')
    expect(accounting.style.display).toBe('block')
  })

  it('a rich-text cell prints its runs with colour and subscript', () => {
    const data = {
      p: toRichTextDocument('H2O red', [
        { text: 'H', bold: false, italic: false, underline: false, strikethrough: false },
        {
          text: '2',
          bold: false,
          italic: false,
          underline: false,
          strikethrough: false,
          vertAlign: 'subscript',
        },
        { text: 'O ', bold: false, italic: false, underline: false, strikethrough: false },
        {
          text: 'red',
          bold: true,
          italic: false,
          underline: false,
          strikethrough: false,
          color: '#FF0000',
        },
      ]),
    }
    const doc = layout(sheet([[{ text: 'H2O red', data }]], [200]))
    const [cell] = rowCells(doc, 0)
    expect(cell!.textContent).toBe('H2O red')
    const spans = Array.from(cell!.querySelectorAll('span'))
    const sub = spans.find((span) => span.textContent === '2')!
    expect(sub.style.verticalAlign).toBe('sub')
    const red = spans.find((span) => span.textContent === 'red')!
    expect(red.style.color).toBe('rgb(255, 0, 0)')
    expect(red.style.fontWeight).toBe('700')
  })

  it('text running past the last column extends the printed columns to cover it', () => {
    // measureGridText: 5.3px a character ('x' and 'o' 7.5px), 3pt (4px) left padding
    const long = 'a'.repeat(40) // 212px
    const widths = (doc: Document) =>
      Array.from(doc.querySelectorAll('col'), (col) => col.style.width)
    // A1 reaches 4 + 212 = 216px: past A and B (100 + 60), into the third 64px column
    const left = layout(sheet([[{ text: long }, { text: '' }]], [100, 60]))
    expect(widths(left)).toEqual([`${pt(100)}pt`, `${pt(60)}pt`, `${pt(64)}pt`])
    expect(runOn(rowCells(left, 0)[0])).toEqual({ left: 0, right: pt(60 + 64) })
    // the indent moves the text's end further right
    const indented = layout(
      sheet([[{ text: long, style: { pd: { l: 48 } } }, { text: '' }]], [100, 60]),
    )
    expect(widths(indented)).toHaveLength(4)
    // a rich-text cell is measured run by run, each in its own font
    const rich = {
      p: toRichTextDocument(long, [
        { text: long, bold: true, italic: false, underline: false, strikethrough: false },
      ]),
    }
    expect(
      widths(layout(sheet([[{ text: long, data: rich }, { text: '' }]], [100, 60]))),
    ).toHaveLength(3)
    // centred text reaches half its width past the cell's centre: 50 + 106 = 156px, in B
    const centred = layout(sheet([[{ text: long, style: { ht: 2 } }, { text: '' }]], [100, 60]))
    expect(widths(centred)).toHaveLength(2)
    // only the row's last text cell runs on past the range, and only rightwards
    const stops = sheet(
      [
        [{ text: long }, { text: 'x' }],
        [{ text: '' }, { text: long, style: { ht: 3 } }],
        [{ text: long, style: { tb: 3 } }, { text: '' }],
        [{ text: '1'.repeat(40), value: 1e39 }, { text: '' }],
      ],
      [100, 60],
    )
    expect(widths(layout(stops))).toHaveLength(2)
  })

  it('a print area is not extended for text running past it', () => {
    const doc = layout(sheet([[{ text: 'a'.repeat(40) }, { text: '' }]], [100, 60]), {
      printAreas: ['A1:B1'],
    })
    expect(doc.querySelectorAll('col')).toHaveLength(2)
    expect(runOn(rowCells(doc, 0)[0])).toEqual({ left: 0, right: pt(60) })
  })
})

const FIXTURES = path.join(__dirname, '../../../fixtures/sheets')
beforeAll(measureGridText)
const client = new XlsxWorkerClient({ workerFactory: nodeWorker, timeoutMs: 60_000 })
afterAll(() => client.dispose())

type EngineCell = Parameters<typeof patchWorksheetRangeInner>[3][number]

/** The first sheet of a fixture as the engine opens it, as the print layout reads it. */
async function fixtureSheet(name: string): Promise<
  PrintWorksheet & {
    grid: Worksheet
    skeleton: SpreadsheetSkeleton
    validations: ReturnType<typeof toUniverDvRule>[]
  }
> {
  const bytes = new Uint8Array(fs.readFileSync(path.join(FIXTURES, name)))
  const raw = await client.open<Record<string, unknown>>(bytes, name, 'en')
  const meta: WorkbookFile = await workbookMetadata(raw, { id: name, name, bytes })
  try {
    const first = meta.sheets[0]!
    const result = await client.readRange<{
      cells: EngineCell[]
      rows: { row: number; height?: number }[]
      dataValidations: Parameters<typeof toUniverDvRule>[0][]
    }>({
      sessionId: meta.sessionId,
      sheetId: first.id,
      range: {
        startRow: 0,
        endRow: first.rowCount - 1,
        startColumn: 0,
        endColumn: first.columnCount - 1,
      },
    })
    // Supply the new wire fields while the generated WASM awaits the merge-time rebuild.
    if (name.startsWith('02-'))
      for (const cell of result.cells)
        if (cell.column === 1 && [15, 16].includes(cell.row))
          meta.styles[cell.styleIndex!]!.vertAlign = cell.row === 15 ? 'superscript' : 'subscript'
    let matrix: ICellData[][] = []
    patchWorksheetRangeInner(
      {
        getRange: () => ({
          setValues: (values: ICellData[][]) => {
            matrix = values
          },
        }),
        getSheet: () => ({ getMergedCell: () => null, getColumnWidth: () => 220 }),
      } as never,
      undefined,
      {
        startRow: 0,
        endRow: first.rowCount - 1,
        startColumn: 0,
        endColumn: first.columnCount - 1,
      },
      result.cells,
      meta.styles,
      [],
      [],
      null,
      false,
    )
    const rows: FakeCell[][] = Array.from({ length: first.rowCount }, () => [])
    for (const cell of result.cells) {
      const style = cell.styleIndex === undefined ? undefined : meta.styles[cell.styleIndex]
      const text = cell.value === null || cell.value === undefined ? '' : String(cell.value)
      rows[cell.row]![cell.column] = {
        text,
        value: cell.value,
        style: style ? (toUniverStyle(style) as Record<string, unknown>) : null,
        data: matrix[cell.row]?.[cell.column] as Record<string, unknown>,
      }
    }
    const widths = Array.from({ length: first.columnCount }, (_, column) => {
      const width = first.columnWidths.find(
        (span) => span.startColumn <= column && column <= span.endColumn,
      )?.width
      return characterWidthToPixels(width ?? first.defaultColumnWidth ?? 8.43)
    })
    const heights: number[] = []
    for (const row of result.rows) if (row.height) heights[row.row] = (row.height * 4) / 3
    const defaultHeight = ((first.defaultRowHeight ?? 15) * 4) / 3
    const styles = new Styles()
    const grid = new Worksheet(
      'wb',
      {
        id: 's1',
        name: 'S1',
        rowCount: first.rowCount,
        columnCount: first.columnCount,
        columnData: Object.fromEntries(widths.map((w, column) => [column, { w }])),
        cellData: Object.fromEntries(
          matrix.map((row, r) => [r, Object.fromEntries(row.map((c, i) => [i, c]))]),
        ),
      },
      styles,
    )
    const skeleton = new SpreadsheetSkeleton(
      grid,
      styles,
      new LocaleService(),
      new ContextService(),
      new ConfigService(),
      undefined as unknown as Injector,
    )
    return Object.assign(
      sheet(
        rows,
        widths,
        Array.from({ length: first.rowCount }, (_, row) => heights[row] ?? defaultHeight),
      ),
      {
        grid,
        skeleton,
        validations: result.dataValidations.map((rule, i) => toUniverDvRule(rule, `dv-${i}`, meta)),
      },
    )
  } finally {
    await client.close(meta.sessionId)
  }
}

/** the printed cell that shows `text` exactly */
const cellWith = (doc: Document, text: string) =>
  Array.from(doc.querySelectorAll('td')).filter((td) => td.textContent === text)

describe('Office fixtures in print', () => {
  it("fixture 03's cells print in their columns", async () => {
    const worksheet = await fixtureSheet('03-alignment-wrap-rotation.xlsx')
    const doc = layout(worksheet)
    const widths = Array.from({ length: 7 }, (_, column) => worksheet.getColumnWidth(column))
    expect(doc.querySelector('table')!.style.width).toBe(
      `${pt(widths.reduce((total, width) => total + width, 0))}pt`,
    )
    // B4 (right) is right-aligned in its own column
    const right = rowCells(doc, 3)[1]!
    expect(right.textContent).toBe('Aligned text')
    expect(right.style.textAlign).toBe('right')
    // the vertically aligned group C11:G11 is printed, one cell per column
    const group = rowCells(doc, 10).slice(2, 7)
    expect(group.map((cell) => cell.textContent)).toEqual([
      'top',
      'center',
      'bottom',
      'justify',
      'distributed',
    ])
    expect(group[0]!.style.verticalAlign).toBe('top')
    expect(group[1]!.style.verticalAlign).toBe('middle')
    // indents 1 to 3 pad the text further each step
    const indents = [15, 16, 17].map((row) =>
      parseFloat(rowCells(doc, row - 1)[1]!.style.paddingLeft),
    )
    expect(indents[0]).toBeLessThan(indents[1]!)
    expect(indents[1]).toBeLessThan(indents[2]!)
    // the right indent pads the number from the right
    const number = rowCells(doc, 17)[1]!
    expect(number.style.textAlign).toBe('right')
    expect(parseFloat(number.style.paddingRight)).toBeGreaterThan(3)
    // the overflow sample runs on into the empty cells to its right
    const overflow = cellWith(
      doc,
      'Text without wrap overflows into empty neighbouring cells to the right',
    )[0]
    expect(runOn(overflow)?.right).toBeGreaterThan(0)
  }, 60_000)

  it("fixture 02's rich text prints its runs", async () => {
    const doc = layout(await fixtureSheet('02-fonts-fills-borders.xlsx'))
    const [rich] = cellWith(doc, 'Red/Green/Blue|Bold|Plain|E=mc2')
    expect(
      rowCells(doc, 15)[1]!.querySelector('span[style*="vertical-align"]')?.getAttribute('style'),
    ).toContain('vertical-align:super')
    expect(
      rowCells(doc, 16)[1]!.querySelector('span[style*="vertical-align"]')?.getAttribute('style'),
    ).toContain('vertical-align:sub')
    const spans = Array.from(rich!.querySelectorAll('span'))
    expect(spans.find((span) => span.textContent === 'Red')!.style.color).toBe('rgb(255, 0, 0)')
    expect(spans.find((span) => span.textContent === 'Green')!.style.fontWeight).toBe('700')
    expect(spans.find((span) => span.textContent === '2')!.style.verticalAlign).toBe('super')
    const [chemical] = cellWith(doc, 'H2SO4+2NaOH→Na2SO4+2H2O')
    const subscripts = Array.from(chemical!.querySelectorAll('span')).filter(
      (span) => span.style.verticalAlign === 'sub',
    )
    expect(subscripts.map((span) => span.textContent)).toEqual(['2', '4', '2', '4', '2'])
  }, 60_000)
})

// Deterministic metrics avoid depending on the machine's installed fonts.
function measureGridText() {
  ;(FontCache as unknown as { _context: unknown })._context = {
    font: '',
    textBaseline: 'alphabetic',
    measureText: (text: string) => ({
      width: [...text].reduce((w, ch) => w + ('xo'.includes(ch) ? 7.5 : 5.3), 0),
      fontBoundingBoxAscent: 12,
      fontBoundingBoxDescent: 3,
      actualBoundingBoxAscent: 12,
      actualBoundingBoxDescent: 3,
    }),
  }
}

function gridFont(
  worksheet: Awaited<ReturnType<typeof fixtureSheet>>,
  row: number,
  column: number,
) {
  const cell = worksheet.grid.getCell(row, column)!
  const style = worksheet.skeleton.getStyles().getStyleByCell(cell)
  const skeleton = worksheet.skeleton as any
  skeleton._setFontStylesCache(row, column, cell, style)
  return skeleton.stylesCache.fontMatrix.getValue(row, column)
}

describe('Excel display fixtures', () => {
  it('fixture 03 fill repeats across the grid cell and follows column resizing', async () => {
    measureGridText()
    installLongTextRender()
    const worksheet = await fixtureSheet('03-alignment-wrap-rotation.xlsx')
    const cache = gridFont(worksheet, 4, 1)
    const drawn: string[] = []
    const ctx = { save() {}, restore() {}, fillText: (text: string) => drawn.push(text) }
    const paint = (width: number) =>
      (Font.prototype as any)._renderText.call(
        {},
        ctx,
        4,
        1,
        {
          startX: 0,
          endX: width,
          startY: 0,
          endY: 40,
          fontCache: cache,
        },
        worksheet.skeleton.overflowCache,
      )
    // Excel's PDF shows 14 complete copies of xo in B5, no partial copy.
    paint(worksheet.getColumnWidth(1))
    expect(drawn.pop()).toBe('xo'.repeat(14))
    paint(115)
    expect(drawn.pop()).toBe('xo'.repeat(7))
    expect(cache.cellData.v).toBe('xo')
    expect(cache.wrapStrategy).toBe(WrapStrategy.CLIP)
    expect(worksheet.skeleton.overflowCache.getValue(4, 1)).toBeUndefined()
  })

  it('fixture 03 justify wraps and justifies the grid text without wrapText', async () => {
    measureGridText()
    const worksheet = await fixtureSheet('03-alignment-wrap-rotation.xlsx')
    const cache = gridFont(worksheet, 5, 1)
    expect(cache.wrapStrategy).toBe(WrapStrategy.WRAP)
    const skeleton = cache.documentSkeleton
    expect(skeleton).toBeDefined()
    // The document paint path lays out at the current cell width.
    skeleton.getViewModel().getDataModel().updateDocumentDataPageSize(worksheet.getColumnWidth(1))
    skeleton.calculate()
    const lines = skeleton.getSkeletonData().pages[0].sections[0].columns[0].lines
    const text = (line: any) =>
      line.divides
        .flatMap((d: any) => d.glyphGroup.map((g: any) => g.content))
        .join('')
        .trim()
    expect(lines.map(text)).toEqual([
      'Justified text spreads across the cell',
      'width when it wraps onto more lines',
    ])
    const first = lines[0].divides[0]
    expect(first.glyphGroupWidth).toBeCloseTo(first.width)
    const last = lines[1].divides[0]
    expect(last.glyphGroupWidth).toBeLessThan(last.width)
  })

  it('fixture 03 fill and justify print as in Excel', async () => {
    measureGridText()
    const doc = layout(await fixtureSheet('03-alignment-wrap-rotation.xlsx'))
    expect(rowCells(doc, 4)[1]!.textContent).toBe('xo'.repeat(14))
    expect(rowCells(doc, 4)[1]!.style.paddingLeft).toBe('1.5pt')
    expect(rowCells(doc, 4)[1]!.style.paddingRight).toBe('1.5pt')
    const justified = rowCells(doc, 5)[1]!
    expect(justified.style.textAlign).toBe('justify')
    expect(justified.style.whiteSpace).toBe('pre-wrap')
    expect(runOn(justified)).toBeNull()
  })

  it('fixture 03 distributed prints its first word at the left edge and its last at the right', async () => {
    measureGridText()
    const worksheet = await fixtureSheet('03-alignment-wrap-rotation.xlsx')
    const doc = layout(worksheet)
    const spans = Array.from(doc.querySelectorAll<HTMLElement>('span.dist'))
    const aligned = spans.find((span) => span.textContent === 'Aligned')!
    const text = spans.find((span) => span.textContent === 'text')!
    expect(aligned.parentElement).toBe(text.parentElement)
    const box = aligned.parentElement!
    const widthPt = parseFloat(box.style.width)
    // B's width, less 3pt padding on each side; 'text' is 3 x 5.3 + 7.5 px wide
    expect(parseFloat(aligned.style.left)).toBe(3)
    expect(parseFloat(text.style.left) + (3 * 5.3 + 7.5) * 0.75).toBeCloseTo(widthPt - 3, 1)
    expect(aligned.style.top).toBe(text.style.top)
    // the vertically distributed G11 prints as one centred line
    const vertical = spans.find((span) => span.textContent === 'distributed')!
    const cell = vertical.parentElement!
    const lineHeightPt = parseFloat(vertical.style.lineHeight)
    expect(parseFloat(vertical.style.top)).toBeCloseTo(
      (parseFloat(cell.style.height) - lineHeightPt) / 2,
      1,
    )
  })

  it('fixture 31 vertical distributed spreads its lines from the top to the bottom', async () => {
    measureGridText()
    const doc = layout(await fixtureSheet('31-distributed-alignment.xlsx'))
    const spans = Array.from(doc.querySelectorAll<HTMLElement>('span.dist'))
    // B13 keeps its manual breaks (distributed text wraps) and spreads the three lines
    const lines = ['line one', 'line two', 'line three'].map((text) =>
      spans.find((span) => span.textContent === text)!,
    )
    const tops = lines.map((span) => parseFloat(span.style.top))
    const box = lines[0]!.parentElement!
    const lineHeightPt = parseFloat(lines[0]!.style.lineHeight)
    expect(tops[0]).toBeCloseTo(1, 1)
    expect(tops[2]! + lineHeightPt).toBeCloseTo(parseFloat(box.style.height) - 1, 1)
    expect(tops[1]! - tops[0]!).toBeCloseTo(tops[2]! - tops[1]!, 1)
    // C13's single line is centred between them
    const single = spans.find((span) => span.textContent === '単一行')!
    expect(parseFloat(single.style.top)).toBeCloseTo(tops[1]!, 1)
  })

  it('fixture 16 A6 overflows across empty list-validation cells in the grid and print', async () => {
    measureGridText()
    const worksheet = await fixtureSheet('16-data-validation.xlsx')
    const book = parityWorkbook({}, true, { validation: true })
    try {
      const api = book.runtime.univerAPI
      const sheet = api.getActiveWorkbook()!.getActiveSheet()!
      const rule = worksheet.validations.find((rule) => rule?.formula1 === '=ProductList')!
      expect(rule.type).toBe('list')
      const validation = api.newDataValidation().requireValueInList(['Laptop', 'Dock']).build()
      validation.rule = { ...validation.rule, ...rule }
      expect(validation.rule.renderMode).toBe(DataValidationRenderMode.TEXT)
      sheet.getRange('B2:B50').setDataValidation(validation)
      const installed = installInvalidDataMarkerSuppression(book.runtime)
      const service = book.runtime.univer.__getInjector().get(SheetInterceptorService)
      const intercept = service.fetchThroughInterceptors(
        INTERCEPTOR_POINT.CELL_CONTENT,
        InterceptorEffectEnum.Style,
      )
      const raw = worksheet.grid.getCellRaw(5, 1)
      expect(raw?.v).toBeFalsy()
      // The validation render controller sets coverable:false even on B6,
      // which has no <c> in this fixture.
      const rendered = intercept({ coverable: false }, {
        unitId: 'parity-workbook',
        subUnitId: 'sheet-1',
        row: 5,
        col: 1,
        rawData: raw,
        workbook: (book.workbook as any)._workbook,
        worksheet: worksheet.grid,
      } as never)
      worksheet.grid.getCellMatrix().setValue(5, 1, rendered!)
      const cache = gridFont(worksheet, 5, 0)
      expect(worksheet.skeleton.overflowCache.getValue(5, 0)?.endColumn).toBeGreaterThan(0)
      expect(cache.cellData.v).toContain('before validation).')
      expect(runOn(rowCells(layout(worksheet), 5)[0])?.right).toBeGreaterThan(0)
      installed.dispose()
    } finally {
      book.dispose()
    }
  })
})
