// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { draftFromSelection, formatCellsCommands } from '../src/renderer/format-cells'
import {
  DEFAULT_NUMFMT_OPTIONS,
  NUMFMT_CATEGORIES,
  numfmtPattern,
} from '../src/renderer/numfmt-dialog'
import { namesProtection } from '../src/renderer/app/names-protection'
import { t } from '../src/renderer/i18n/locale'
import { pivotDefinitionsOf } from '../src/renderer/sheet-pivots'
import { ConditionalFormattingService } from '@univerjs/preset-sheets-conditional-formatting'
import { settleConditionalFormats } from '../src/renderer/cf-settle'
import { FUniver } from '@univerjs/core/lib/facade'
import { ICommandService, CommandType, CellValueType } from '@univerjs/core'
import { SET_ZOOM_OPERATION, setWorkbookMdw } from '../src/renderer/app-constants'
import { applyImageOps } from '@gladoffice/image-editor/agent'
import { PictureDoc } from '@gladoffice/image-editor/doc'
import { blank } from '@gladoffice/image-editor/pixels'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { encodePng } from '@gladoffice/platform/png'
import { sameBytes } from '@gladoffice/platform/same-bytes'
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { dvRuleSummary, validationDate } from '@gladoffice/sheets-core/data-validation'
import type {
  CfRule,
  DvRule,
  WorkbookOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { insertAiImageVisual } from '../src/renderer/visual-actions'
import { applyChartEdit, applyShapeEdit } from '../src/renderer/visual-edit-sync'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
beforeEach(async () => {
  f = await editWorkbook(client, madeWorkbook())
})
afterEach(closeWorkbooks)
const sheetId = 'data'

async function run(...ops: WorkbookOperation[]) {
  for (const op of ops) {
    const result = await f.runOps([op])
    expect(result.ok, result.reason).toBe(true)
  }
}

async function reopen() {
  const { bytes } = await f.saved()
  f.dispose()
  const book = await liveWorkbook(bytes)
  expect(sameBytes(bytes, await book.save())).toBe(true)
  const file = book.state().file
  const sheet = file.sheets.find((s) => s.name === 'Data')!
  const range = await window.desktopApi.readWorkbookRange({
    sessionId: file.sessionId,
    sheetId: sheet.id,
    range: {
      startRow: 0,
      endRow: sheet.rowCount - 1,
      startColumn: 0,
      endColumn: sheet.columnCount - 1,
    },
  })
  return { file, sheet, range, grid: book.sheet('Data'), book }
}

it('inserted charts reopen with their edited titles, axes, colours and labels', async () => {
  const kinds = [
    'column',
    'bar',
    'line',
    'area',
    'pie',
    'doughnut',
    'scatter',
    'radar',
    'combo',
  ] as const
  for (const chartType of kinds) {
    await run({ op: 'add_chart', sheetId, chartType, dataRange: 'A1:C5' })
    const chart = f.state.editJournal.visualAdds.at(-1)!
    const axes =
      chartType === 'pie' || chartType === 'doughnut'
        ? {}
        : { axisTitles: { category: 'Day', value: 'Sales' }, valueAxis: { min: 5, max: 75 } }
    applyChartEdit(f.visuals, chart.id, {
      title: chartType + ' & Co',
      seriesColors: { 0: '#125ABC' },
      legend: 'bottom',
      dataLabels: 'value',
      dataLabelFormat: '0.00',
      ...axes,
    })
  }
  const { file } = await reopen()
  expect(file.visuals).toHaveLength(kinds.length)
  for (const [i, visual] of f.state.editJournal.visualAdds.entries()) {
    const chart = visual.chart!
    const { title, chartTypes, axisTitles, valueAxis, legend, dataLabels, dataLabelFormat } = chart
    const saved = file.visuals[i]!.chart!
    expect(saved, title).toMatchObject({
      title,
      chartTypes,
      legend,
      dataLabels,
      dataLabelFormat,
      ...(axisTitles && { axisTitles, valueAxis }),
    })
    expect(saved.series, title).toMatchObject(chart.series.map(({ values }) => ({ values })))
    expect(saved.series[0]!.color, title).toBe(chart.series[0]!.color)
  }
})

it('a resized picture, a shape and a sparkline reopen once in their cells', async () => {
  const pixels = blank(3, 2)
  pixels.data.set([255, 0, 0, 255], 4)
  const doc = new PictureDoc(3, 2, pixels)
  const png = () =>
    bytesToDataUrl(encodePng(doc.width, doc.height, doc.flatten().data), 'image/png')
  insertAiImageVisual(
    f.appContext().visualContext(),
    f.runtime,
    f.state,
    { op: 'add_image', sheetId, path: 'dot.png', anchorCell: 'B3' },
    { dataUrl: png(), mediaType: 'image/png', width: 3, height: 2 },
  )
  const image = f.state.editJournal.visualAdds[0]!
  const anchor = { ...image.anchor, toColumn: 5, toRow: 10 }
  applyShapeEdit(f.visuals, image.id, { anchor })
  const result = await applyImageOps(doc, [
    { op: 'rotate', direction: 'right' },
    { op: 'flip', direction: 'horizontal' },
    { op: 'crop', x: 0, y: 1, width: 2, height: 2 },
  ])
  expect(result).toMatchObject({ changed: true })
  applyShapeEdit(f.visuals, image.id, { imageDataUrl: png() })
  const shape = { shapeType: 'ellipse', fillColor: '#DE4123', text: 'Tea & cake\nToday' } as const
  await run(
    { op: 'add_shape', sheetId, anchorCell: 'H2', ...shape },
    {
      op: 'add_sparkline',
      sheetId,
      dataRange: 'A2:D2',
      targetCell: 'E2',
      type: 'column',
      color: '#AB1122',
    },
  )
  const { file, sheet } = await reopen()
  expect(file.visuals).toMatchObject([
    { kind: 'image', anchor, mediaType: 'image/png' },
    { kind: 'shape', ...shape },
  ])
  const media = await window.desktopApi.readWorkbookMedia({
    sessionId: file.sessionId,
    visualId: file.visuals[0]!.id,
  })
  expect('data:image/png;base64,' + media.base64).toBe(png())
  expect(sheet.sparklines).toMatchObject([
    { type: 'column', color: '#AB1122', cells: [{ cell: 'E2', sourceRef: "'Data'!$A$2:$D$2" }] },
  ])
})

it('Format Cells keeps custom and regional formats, alignment, font, fill and protection', async () => {
  f.select('A1')
  const initial = draftFromSelection(null)
  for (const cmd of formatCellsCommands(initial, {
    ...initial,
    pattern: '0.00" kg"',
    family: 'Arial',
    size: '14',
    bold: 'on',
    italic: 'on',
    underline: 'on',
    strike: 'on',
    fontColor: '#215ABC',
    fill: '#123456',
    hAlign: 'left',
    vAlign: 'top',
    wrapText: 'on',
    rotation: '-45',
    indent: '2',
    locked: 'off',
    hidden: 'on',
  }))
    await f.run(cmd)
  f.select('B1')
  await f.run('format:[$€-407]#,##0.00')
  const { file, range } = await reopen()
  expect(range.cells.slice(0, 2).map((c) => file.styles[c.styleIndex!])).toMatchObject([
    {
      numberFormat: '0.00" kg"',
      fontFamily: 'Arial',
      fontSize: 14,
      bold: true,
      italic: true,
      underline: true,
      strikethrough: true,
      fontColor: '#215ABC',
      fillColor: '#123456',
      horizontalAlignment: 'left',
      verticalAlignment: 'top',
      wrapText: true,
      textRotation: 135,
      indent: 2,
      locked: false,
      hidden: true,
    },
    { numberFormat: '[$€-407]#,##0.00' },
  ])
})

it('number formats from the dialog reopen with their original patterns', async () => {
  const patterns = NUMFMT_CATEGORIES.map((category) =>
    numfmtPattern({ ...DEFAULT_NUMFMT_OPTIONS, category, custom: '[Blue]0.000' }),
  )
  for (const [i, pattern] of patterns.entries()) {
    f.select('B' + (i + 1))
    await f.run('format:' + pattern)
  }
  const { range, file } = await reopen()
  expect(
    range.cells.filter((c) => c.column === 1).map((c) => file.styles[c.styleIndex!]!.numberFormat),
  ).toEqual(patterns)
})

it('border presets keep only the chosen edges', async () => {
  f.select('A1:B2')
  await f.run('border:outer')
  f.select('A4:B5')
  await f.run('border:thick-outer')
  for (const [i, edge] of ['top', 'bottom', 'left', 'right'].entries()) {
    f.select('D' + (2 * i + 1))
    await f.run('border:' + edge)
  }
  f.select('A8')
  await f.run('border:all')
  await f.run('border:none')
  const { range, file } = await reopen()
  function edges(row: number, column: number) {
    const cell = range.cells.find((c) => c.row === row && c.column === column)!
    const { borderTop, borderBottom, borderLeft, borderRight } = file.styles[cell.styleIndex!]!
    return [borderTop, borderBottom, borderLeft, borderRight].map((side) => side?.style)
  }
  expect(edges(0, 0)).toEqual(['thin', undefined, 'thin', undefined])
  expect(edges(4, 1)).toEqual([undefined, 'medium', undefined, 'medium'])
  expect(edges(7, 0).some(Boolean)).toBe(false)
  for (let i = 0; i < 4; i++)
    expect(edges(2 * i, 3)).toEqual([0, 1, 2, 3].map((n) => (n === i ? 'thin' : undefined)))
})

it('Format Cells keeps each border stroke and its colour', async () => {
  const styles = ['thin', 'medium', 'thick', 'double', 'hair', 'dashed', 'dotted']
  for (const [i, style] of styles.entries()) {
    f.select('A' + (i * 2 + 1))
    await f.run('border:all:#156ABC:' + style)
  }
  const { file, range } = await reopen()
  expect(
    range.cells
      .filter((c) => c.column === 0 && c.row % 2 === 0)
      .map((c) => file.styles[c.styleIndex!]),
  ).toMatchObject(
    styles.map((style) => {
      const edge = { style, color: '#156ABC' }
      return { borderTop: edge, borderBottom: edge, borderLeft: edge, borderRight: edge }
    }),
  )
})

it('links, rich text and a note reopen on the intended cells', async () => {
  f.sheet()
    .getRange('D1')
    .setValue({
      v: 'Red tea',
      p: {
        id: 'd',
        documentStyle: {},
        body: {
          dataStream: 'Red tea\r\n',
          textRuns: [{ st: 0, ed: 3, ts: { bl: 1, cl: { rgb: '#FF0000' } } }],
        },
      },
    })
  const targets = ['https://example.org/a?x=1&y=2', 'mailto:a@example.org', 'Other!A1']
  for (const [i, target] of targets.entries())
    await run({ op: 'set_hyperlink', sheetId, address: 'A' + (i + 1), target })
  await run({ op: 'set_note', sheetId, address: 'B2', text: 'Tea & milk\nNo sugar' })
  const { sheet, range } = await reopen()
  expect(range.hyperlinks).toMatchObject(
    targets.map((target, row) => ({ row, column: 0, target: row === 2 ? '#' + target : target })),
  )
  expect(sheet.comments).toMatchObject([{ row: 1, column: 1, text: 'Tea & milk\nNo sugar' }])
  expect(range.cells[3]).toMatchObject({
    value: 'Red tea',
    rich: [{ text: 'Red', bold: true, color: '#FF0000' }, { text: ' tea' }],
  })
})

it('row and column sizes, hiding, outlines, merge and panes reopen together', async () => {
  setWorkbookMdw(8)
  await run(
    { op: 'set_row_height', sheetId, row: 3, count: 1, heightPoints: 30 },
    { op: 'set_col_width', sheetId, column: 'B', count: 1, widthPx: 160 },
    { op: 'set_rows_hidden', sheetId, row: 4, count: 1, hidden: true },
    { op: 'set_cols_hidden', sheetId, column: 'D', count: 1, hidden: true },
    { op: 'group_rows', sheetId, row: 6, count: 2 },
    { op: 'group_cols', sheetId, column: 'B', count: 2 },
    { op: 'merge_cells', sheetId, range: 'A8:B8' },
    { op: 'set_freeze', sheetId, rows: 2, columns: 1 },
    { op: 'set_tab_color', sheetId, color: '#AA4422' },
  )
  await f.run('toggle-gridlines')
  f.runtime.univer
    .__getInjector()
    .get(ICommandService)
    .registerCommand({ id: SET_ZOOM_OPERATION, type: CommandType.OPERATION, handler: () => true })
  await f.command(SET_ZOOM_OPERATION, { zoomRatio: 1.5 })
  const { sheet, grid, range } = await reopen()
  expect(grid.getSheet().getConfig().zoomRatio).toBe(1.5)
  expect(sheet).toMatchObject({
    freeze: { frozenColumns: 1, frozenRows: 2 },
    tabColor: '#AA4422',
    showGridLines: false,
    zoomScale: 150,
  })
  expect(grid.getRowHeight(2)).toBe(40)
  expect(grid.getColumnWidth(1)).toBe(160)
  expect(range.rows.filter((r) => r.hidden).map((r) => r.row)).toEqual([3])
  expect(sheet.columnWidths.filter((c) => c.hidden).map((c) => c.startColumn)).toEqual([3])
  expect(range.rows.filter((r) => r.outlineLevel).map((r) => r.row)).toEqual([5, 6])
  expect(sheet.columnWidths.filter((c) => c.outlineLevel).map((c) => c.startColumn)).toEqual([1, 2])
  expect(range.merges).toEqual([{ startRow: 7, endRow: 7, startColumn: 0, endColumn: 1 }])
})

it('print setup, repeated titles, breaks, header and footer survive reopening', async () => {
  await run({
    op: 'set_page_setup',
    sheetId,
    orientation: 'landscape',
    paperSize: 9,
    margins: 'narrow',
    scale: 80,
    printGridlines: true,
    printHeadings: true,
    printArea: 'A1:D10',
    printTitles: '1:2',
    rowBreaks: [5],
    colBreaks: [2],
    header: { center: 'Sales &D' },
    footer: { left: '&A', right: '&P / &N' },
  })
  const { range, sheet } = await reopen()
  expect(range).toMatchObject({
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9,
      margins: { left: 0.25 },
      scale: 80,
      printGridlines: true,
      printHeadings: true,
      oddHeader: '&CSales &D',
      oddFooter: '&L&A&R&P / &N',
    },
    rowBreaks: [5],
    colBreaks: [2],
  })
  expect(sheet).toMatchObject({ printArea: "'Data'!$A$1:$D$10", printTitles: "'Data'!$1:$2" })
})

it('names keep their scopes when a sheet is copied, moved and hidden', async () => {
  await run(
    { op: 'duplicate_sheet', sheetId, name: 'Snapshot' },
    { op: 'move_sheet', sheetId, position: 2 },
    { op: 'set_sheet_hidden', sheetId: 'total', hidden: true },
  )
  const names = namesProtection({ ...f.refs, setMessage: () => {}, setPendingEdits: () => {} })
  expect(
    names.handleDefinedNameAction({ kind: 'add', name: 'Tax', ref: 'Data!$A$1', sheetId: null }),
  ).toBeNull()
  expect(
    names.handleDefinedNameAction({ kind: 'add', name: 'Cost', ref: 'Data!$B$2', sheetId }),
  ).toBeNull()
  const { file, book } = await reopen()
  expect(book.sheet('Snapshot').getRange('A1:D1').getValues()).toEqual([[10, 11, 12, 13]])
  expect(file.sheets.map((s) => [s.name, s.hidden])).toEqual([
    ['Snapshot', false],
    ['Data', false],
    ['Other', true],
  ])
  expect(file.definedNames).toEqual([
    { name: 'Tax', formula: 'Data!$A$1' },
    { name: 'Cost', formula: 'Data!$B$2', sheetIndex: 1 },
  ])
})

it('workbook structure and sheet permissions reopen locked', async () => {
  await run(
    { op: 'protect_sheet', sheetId, protected: true, allow: { sort: true } },
    { op: 'protect_workbook', protected: true },
  )
  const { range, file } = await reopen()
  expect(file.workbookProtection).toMatchObject({ lockStructure: true })
  expect(range.sheetProtection).toMatchObject({
    protected: true,
    allow: { sort: true, insertRows: false },
  })
})

it('sort order and value, text and number filters reopen with the same visible rows', async () => {
  f.sheet()
    .getRange('A2:A5')
    .setValues([['Tea'], ['Milk'], ['Tea'], ['Tea']])
  await run(
    { op: 'sort_range', sheetId, range: 'A1:D5', byColumn: 'B', order: 'desc', hasHeader: true },
    { op: 'set_filter', sheetId, range: 'A1:D5' },
    {
      op: 'set_filter_criteria',
      sheetId,
      column: 'A',
      conditions: { filters: [{ operator: 'equal', value: 'T*' }] },
    },
    { op: 'set_filter_criteria', sheetId, column: 'B', values: ['21', '31', '41'] },
    {
      op: 'set_filter_criteria',
      sheetId,
      column: 'C',
      conditions: { filters: [{ operator: 'greaterThan', value: '25' }] },
    },
  )
  const { grid, range } = await reopen()
  expect(grid.getRange('B2:B5').getValues().flat()).toEqual([51, 41, 31, 21])
  expect(range.autoFilterColumns).toHaveLength(3)
  expect(grid.getFilter()!.getFilteredOutRows()).toEqual([1, 3, 4])
})

it('Save asks to clear a new colour filter and keeps the fill after Clear', async () => {
  f.select('A2')
  await f.run('fill:#FF0000')
  await run({ op: 'set_filter', sheetId, range: 'A1:B4' })
  await f.command('sheet.command.set-filter-criteria', {
    col: 0,
    criteria: { colId: 0, colorFilters: { cellFillColors: ['rgb(255,0,0)'] } },
  })
  expect(f.sheet().getFilter()!.getFilteredOutRows()).toEqual([2, 3])
  await expect(f.saved()).rejects.toThrow(t('appColorFiltersUnsaveable'))
  await f.run('filter-clear')
  const { grid } = await reopen()
  expect(grid.getFilter()!.getFilteredOutRows()).toEqual([])
  expect(grid.getRange('A2').getBackground()).toBe('#FF0000')
})

it('a table keeps its style and banding beside a new PivotTable', async () => {
  f.sheet()
    .getRange('A1:B1')
    .setValues([['Code', 'Sales']])
  f.sheet().getRange('A2').setValue({ v: '001', t: CellValueType.STRING })
  await run(
    {
      op: 'add_table',
      sheetId,
      name: 'Sales',
      range: 'A1:D5',
      style: 'TableStyleDark4',
      bandedRows: false,
    },
    {
      op: 'add_pivot',
      sheetId,
      sourceRange: 'A1:D5',
      targetCell: 'H1',
      rowFields: ['Code'],
      values: [{ field: 'Sales', agg: 'sum' }],
    },
  )
  const values = f.sheet().getRange('H1:I6').getValues()
  // a text sorts after the numbers
  expect(values[4]![0]).toBe('001')
  const { grid, sheet } = await reopen()
  expect(sheet.tables).toMatchObject([
    {
      name: 'Sales',
      styleName: 'TableStyleDark4',
      showRowStripes: false,
      columns: ['Code', 'Sales', '12', '13'],
    },
  ])
  expect(sheet.pivotTables).toHaveLength(1)
  expect(grid.getRange('H1:I6').getValues()).toEqual(values)
})

it('a PivotTable reopens with its Top 10 filter and the same ten items', async () => {
  const rows = Array.from({ length: 11 }, (_, i) => ['Item ' + i, i + 1])
  f.sheet()
    .getRange('A1:B12')
    .setValues([['Item', 'Sales'], ...rows])
  await run({
    op: 'add_pivot',
    sheetId,
    sourceRange: 'A1:B12',
    targetCell: 'H1',
    rowFields: ['Item'],
    values: [{ field: 'Sales', agg: 'sum' }],
    filters: [{ kind: 'value', field: 'Item', valueIndex: 0, op: 'top', count: 10 }],
  })
  const before = f.sheet().getRange('H1:I12').getValues()
  expect(before.slice(1, 11)).toEqual(rows.slice(1))
  const { grid, book, sheet } = await reopen()
  expect(grid.getRange('H1:I12').getValues()).toEqual(before)
  expect(pivotDefinitionsOf(book.state(), sheet.id)[0]!.filters).toEqual([
    { kind: 'value', field: 0, dataField: 0, op: 'top', count: 10 },
  ])
})

it('validation controls and their input and error messages reopen on each cell', async () => {
  const api = FUniver.newAPI(f.runtime.univer)
  f.runtime.univerAPI.newDataValidation = api.newDataValidation.bind(api)
  const kinds: DvRule[] = [
    { kind: 'list', values: ['North', 'South'] },
    { kind: 'listRef', range: 'B1:B4' },
    { kind: 'number', operator: 'greaterThan', value: 1.5 },
    { kind: 'number', integer: true, operator: 'between', value: 1, value2: 10 },
    { kind: 'date', operator: 'lessThan', value: '2027-01-01' },
    { kind: 'textLength', operator: 'equal', value: 4 },
    { kind: 'checkbox' },
    { kind: 'formula', formula: '=A8>0' },
    { kind: 'any' },
  ]
  for (const [i, rule] of kinds.entries()) {
    const validation = {
      ...rule,
      inputTitle: 'Code',
      inputMessage: 'Enter a code',
      errorTitle: 'Check',
      errorMessage: 'Try again',
      errorStyle: 'warning' as const,
    }
    await run({ op: 'set_data_validation', sheetId, range: `A${i + 1}:A${i + 1}`, validation })
  }
  const rules = (grid: typeof f.worksheet) =>
    kinds.map((_, i) => {
      const rule = grid.getRange(i, 0).getDataValidation()!.rule
      return dvRuleSummary(
        rule.type === 'date' ? { ...rule, formula1: validationDate(rule.formula1!, false) } : rule,
      )
    })
  const before = rules(f.sheet())
  const { grid } = await reopen()
  expect(rules(grid)).toEqual(before)
})

it('conditional formats reopen with the same priority, criteria and colours', async () => {
  const format = { fillColor: '#AB1122', bold: true }
  const rules: CfRule[] = [
    { kind: 'number', operator: 'between', value: 20, value2: 80, format },
    { kind: 'blank', blank: true, format },
    { kind: 'duplicate', format },
    { kind: 'duplicate', unique: true, format },
    { kind: 'top10', rank: 3, bottom: true, format },
    { kind: 'formula', formula: '=A2>30', format },
    { kind: 'colorScale', minColor: '#FF0000', midColor: '#FFFFFF', maxColor: '#00FF00' },
    { kind: 'dataBar', color: '#AB1122' },
    { kind: 'iconSet', icons: '3Arrows', reverse: true, showValue: false },
  ]
  for (const rule of rules)
    await run({ op: 'add_conditional_format', sheetId, range: 'A2:D10', rule })
  for (const extra of [
    { subType: 'average', operator: 'greaterThan' },
    { subType: 'text', operator: 'containsErrors' },
  ]) {
    const rule = { type: 'highlightCell', ...extra, style: { bl: 1 } }
    await f.command('sheet.command.add-conditional-rule', {
      rule: { ranges: [f.sheet().getRange('A1:D10').getRange()], rule },
    })
  }
  const shown = (sheet: typeof f.worksheet) =>
    sheet.getConditionalFormattingRules().map(({ rule }) => rule)
  const before = shown(f.sheet())
  expect(before).toHaveLength(11)
  const { grid } = await reopen()
  expect(shown(grid)).toMatchObject(before)
})

it('reopening switches text case and blank comparisons to Excel formulas', async () => {
  f.sheet().getRange('A2').setValue('TEA')
  f.sheet().getRange('B2').clear()
  const format = { bold: true }
  await run(
    {
      op: 'add_conditional_format',
      sheetId,
      range: 'A2:A3',
      rule: { kind: 'text', operator: 'contains', text: 'Tea', format },
    },
    {
      op: 'add_conditional_format',
      sheetId,
      range: 'B2:B3',
      rule: { kind: 'number', operator: 'lessThan', value: 30, format },
    },
  )
  async function highlights(runtime: typeof f.runtime, grid: typeof f.worksheet) {
    const unit = grid.getRange('A2').getUnitId()
    const id = grid.getSheetId()
    await settleConditionalFormats(runtime, unit, id)
    const service = runtime.univer.__getInjector().get(ConditionalFormattingService)
    return [0, 1].map((col) => service.composeStyle(unit, id, 1, col)?.style?.bl === 1)
  }
  const before = await highlights(f.runtime, f.sheet())
  const { book, grid } = await reopen()
  expect(before).toEqual([false, false])
  expect(await highlights(book.runtime, grid)).toEqual([true, true])
  expect(grid.getConditionalFormattingRules().map(({ rule }) => rule)).toMatchObject([
    { subType: 'formula', value: '=B2<30' },
    { subType: 'formula', value: '=NOT(ISERROR(SEARCH("Tea",A2)))' },
  ])
})
