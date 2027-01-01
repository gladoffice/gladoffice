// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What the AI's gate stands on in Sheets (docs/spec/sheets-agent.md, Edits and undo): a part of a
// plan changes the workbook and tells of it in one unbroken run. The contract for every editor
// is agent-gate.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ICommandService } from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverDataValidationPlugin } from '@univerjs/data-validation'
import { UniverSheetsConditionalFormattingPlugin } from '@univerjs/preset-sheets-conditional-formatting'
import '@univerjs/sheets-conditional-formatting/facade'
import { UniverSheetsNotePlugin } from '@univerjs/preset-sheets-note'
import { UniverSheetsDataValidationPlugin } from '@univerjs/sheets-data-validation'
import '@univerjs/sheets-data-validation/facade'
import { FWorksheet } from '@univerjs/sheets/facade'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/facade'
import { UniverSheetsTablePlugin } from '@univerjs/sheets-table'
import '@univerjs/sheets-table/facade'
import { AutoWidthController, SetWorksheetColAutoWidthCommand } from '@univerjs/sheets-ui'
import {
  workbookOperationSchema,
  type WorkbookOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { isManualCalculation } from '../src/renderer/calc-options'
import { applyChangePlan, planFromOps } from '../src/renderer/op-executor'
import { doublesLater, ribbonOpsFixture, settle } from './ribbon-ops-harness'

type Op = WorkbookOperation['op']
/** An operation's own fields; each is on the sheet Data unless it says otherwise. */
type Example<K extends Op> = Partial<Omit<Extract<WorkbookOperation, { op: K }>, 'op'>>

const CHART = 'xl/charts/chart1.xml'
const PIVOT = { rowFields: 'Region', values: [{ field: 'Sales', agg: 'sum' as const }] }
/** One of every operation there is: a new one has no example, which is a type error. */
const EXAMPLES: { [K in Op]: Example<K> } = {
  set_cell: { address: 'B20', value: 'AI' },
  set_formula: { address: 'B20', formula: '=C2*2' },
  clear_cell: { address: 'A2' },
  set_range: { start: 'B20', values: [['a', 1]] },
  clear_range: { range: 'A2:B3' },
  fill_range: { source: 'C2', target: 'C6:C9' },
  copy_range: { source: 'A1:C3', target: 'A20' },
  move_range: { source: 'A1:C3', target: 'A20' },
  convert_to_values: { range: 'D2:D3' },
  format_range: { range: 'A1:C1', format: { bold: true, locked: false } },
  sort_range: { range: 'A1:C5', byColumn: 'C', order: 'desc', hasHeader: true },
  merge_cells: { range: 'F20:G21' },
  unmerge_cells: { range: 'F10:G11' },
  set_row_height: { row: 3, count: 2, heightPoints: 30 },
  set_col_width: { column: 'C', count: 2, widthPx: 150 },
  autofit_row_height: { row: 1, count: 3 },
  autofit_col_width: { column: 'A', count: 2 },
  edit_chart: { chartPath: CHART, title: 'AI' },
  add_chart: { chartType: 'bar', dataRange: 'A1:C5', title: 'AI' },
  add_shape: { shapeType: 'rect', anchorCell: 'F2', text: 'AI' },
  edit_shape: { visualId: 'shape-1', text: 'AI' },
  add_image: { path: 'picture.png', anchorCell: 'F2' },
  set_alt_text: { visualId: 'shape-1', text: 'AI' },
  add_table: { range: 'A1:C5', name: 'Regions' },
  add_table_row: { tableName: 'Sales' },
  add_table_column: { tableName: 'Sales', columnName: 'AI' },
  delete_table_row: { tableName: 'Sales', row: 1 },
  delete_table_column: { tableName: 'Sales', column: 1 },
  add_pivot: { sourceRange: 'A1:C5', targetCell: 'F20', ...PIVOT },
  edit_pivot: { sheetId: 'total', cell: 'E1', ...PIVOT, columnField: 'Name' },
  delete_pivot: { sheetId: 'total', cell: 'E1' },
  set_rows_hidden: { row: 2, count: 2, hidden: true },
  set_cols_hidden: { column: 'B', count: 2, hidden: true },
  set_hyperlink: { address: 'B20', target: 'https://a.example/' },
  protect_sheet: { protected: true },
  set_filter: { range: 'A1:C5' },
  clear_filter: { sheetId: 'total' },
  reapply_filter: { sheetId: 'total' },
  set_filter_criteria: { sheetId: 'total', column: 'A', values: ['a'] },
  add_conditional_format: {
    range: 'C2:C5',
    rule: { kind: 'number', operator: 'greaterThan', value: 15, format: { bold: true } },
  },
  clear_conditional_formats: { sheetId: 'total' },
  set_data_validation: { range: 'B2:B5', validation: { kind: 'list', values: ['West', 'East'] } },
  add_defined_name: { name: 'Mine', ref: 'Data!$A$1' },
  delete_defined_name: { name: 'Theirs' },
  set_page_setup: { orientation: 'landscape' },
  set_freeze: { rows: 1, columns: 1 },
  set_note: { address: 'B20', text: 'AI' },
  refresh_pivot: { sheetId: 'total' },
  insert_rows: { row: 2, count: 2 },
  delete_rows: { row: 2, count: 2 },
  insert_cols: { column: 'B', count: 2 },
  delete_cols: { column: 'B', count: 2 },
  add_sheet: { name: 'AI', rows: 50 },
  delete_sheet: { sheetId: 'total' },
  duplicate_sheet: { name: 'AI' },
  set_sheet_hidden: { sheetId: 'total', hidden: true },
  move_sheet: { position: 2 },
  rename_sheet: { name: 'AI' },
  delete_visual: { visualId: 'shape-1' },
  delete_table: { tableName: 'Sales' },
  find_replace: { range: 'A1:C5', find: 'West', replace: 'AI' },
  add_sparkline: { type: 'line', dataRange: 'C2:C5', targetCell: 'F2' },
  remove_duplicates: { range: 'B1:B5', hasHeader: true },
  text_to_columns: { range: 'E20:E21', delimiter: 'comma' },
  insert_cells: { range: 'A2:B3', shift: 'down' },
  delete_cells: { range: 'A2:B3', shift: 'up' },
  group_rows: { row: 25, count: 2 },
  group_cols: { column: 'B', count: 2 },
  subtotal: { range: 'A1:C5', groupBy: 'B', columns: ['C'], function: 'sum' },
  protect_workbook: { protected: true },
  set_allow_edit_ranges: { ranges: [{ name: 'Mine', range: 'B9:B10' }] },
  apply_cell_style: { range: 'A1:C1', style: 'heading-1' },
  set_tab_color: { color: '#FF0000' },
  set_theme: { colors: 'ember' },
  set_calculation_mode: { mode: 'manual' },
  calculate: {},
  goal_seek: { setCell: 'I7', toValue: 40, byCell: 'I6' },
}
/** It works the values out again and changes nothing a file holds. */
const CHANGES_NOTHING = ['calculate']
const operation = (op: Op) =>
  workbookOperationSchema.parse({ op, sheetId: 'data', ...EXAMPLES[op] })

type Fixture = ReturnType<typeof ribbonOpsFixture>
const fixtures: Fixture[] = []
afterEach(() => fixtures.splice(0).forEach((f) => f.dispose()))

function opened(): Fixture {
  const f = ribbonOpsFixture(true, (univer) => {
    univer.registerPlugin(UniverSheetsFilterPlugin)
    univer.registerPlugin(UniverSheetsNotePlugin)
    univer.registerPlugin(UniverSheetsTablePlugin)
    univer.registerPlugin(UniverSheetsConditionalFormattingPlugin)
    univer.registerPlugin(UniverDataValidationPlugin)
    univer.registerPlugin(UniverSheetsDataValidationPlugin)
  })
  fixtures.push(f)
  const api = FUniver.newAPI(f.runtime.univer)
  f.runtime.univerAPI.newDataValidation = api.newDataValidation.bind(api)
  // Univer's own command; the texts it measures are laid out in a browser
  const injector = f.runtime.univer.__getInjector()
  const getUndoRedoParamsOfColWidth = (params: object) => ({
    redos: [{ id: 'sheet.mutation.set-worksheet-col-width', params: { ...params, colWidth: 140 } }],
    undos: [{ id: 'sheet.mutation.set-worksheet-col-width', params: { ...params, colWidth: 88 } }],
  })
  injector.add([AutoWidthController, { useValue: { getUndoRedoParamsOfColWidth } as never }])
  injector.get(ICommandService).registerCommand(SetWorksheetColAutoWidthCommand)
  doublesLater(f)
  return f
}

const ROWS = [
  ['Name', 'Region', 'Sales'],
  ['a', 'West', 10],
  ['b', 'East', 20],
  ['c', 'West', 30],
  ['d', 'North', 5],
]
/** Everything the operations work on, in the sheets Data and Total. */
async function fill(f: Fixture): Promise<void> {
  const cells = (sheetId: string, range: string, values: (string | number)[][]) =>
    f.sheet(sheetId).getRange(range).setValues(values)
  cells('data', 'A1:C5', ROWS)
  cells('total', 'A1:C5', ROWS)
  cells('data', 'E20:E21', [['a,b'], ['c,d']])
  cells('data', 'A30:B32', [
    ['Name', 'Sales'],
    ['a', 1],
    ['b', 2],
  ])
  f.sheet().getRange('D2').setFormula('=C2*2')
  Object.assign(f.state.file, {
    themeColors: Array.from({ length: 12 }, () => '#000000'),
    themeFonts: { major: 'Calibri Light', minor: 'Calibri' },
    styles: [],
  })
  f.state.sheetProtectedRanges.set('data', [])
  ;(f.state.file.visuals as unknown[]).push({
    id: 'chart-1',
    sheetId: 'data',
    kind: 'chart',
    chartPath: CHART,
    drawingPath: 'xl/drawings/drawing1.xml',
    drawingIndex: 0,
    anchor: { fromRow: 1, fromColumn: 1, toRow: 3, toColumn: 3 },
    chart: { chartTypes: ['bar'], title: 'Sales', series: [{ name: 'Sales', values: [1] }] },
  })
  const made = await f.runOps([
    { op: 'merge_cells', sheetId: 'data', range: 'F10:G11' },
    { op: 'add_defined_name', name: 'Theirs', ref: 'Data!$B$1' },
    { op: 'set_filter', sheetId: 'total', range: 'A1:C5' },
    { ...operation('add_conditional_format'), sheetId: 'total' } as WorkbookOperation,
    { op: 'add_table', sheetId: 'data', range: 'A30:B32', name: 'Sales' },
    { op: 'add_shape', sheetId: 'data', shapeType: 'rect', anchorCell: 'E5', text: 'Theirs' },
  ])
  expect(made).toMatchObject({ ok: true })
  Object.assign(f.state.editJournal.visualAdds[0]!, { id: 'shape-1' })
}

/** A PivotTable of the file at Total E1 over Data A1:C5, whose rows then take no new ones. */
function addPivot(f: Fixture): void {
  const names = ['West', 'East', 'North']
  const path = 'xl/pivotTables/pivotTable1.xml'
  const total = f.state.file.sheets.find((sheet) => sheet.id === 'total')!
  const cachePath = 'xl/pivotCache/cache1.xml'
  total.pivotTables.push({ path, cachePath, outputRef: 'E1:F5', name: 'Pivot1' })
  total.pivotRanges.push({ startRow: 0, endRow: 4, startColumn: 4, endColumn: 5 })
  f.state.pivotDefinitions.set(path, {
    outputRef: 'E1:F5',
    firstDataRow: 1,
    firstDataCol: 1,
    fields: [
      { name: 'Name', sharedItems: ['a', 'b', 'c', 'd'] },
      { name: 'Region', sharedItems: names },
      { name: 'Sales', sharedItems: [] },
    ],
    fieldItems: [[], names.map((_, x) => ({ x, hidden: false })), []],
    rowFields: [1],
    colFields: [],
    rowLines: [0, 1, 2, null].map((i) => ({
      t: i === null ? 'grand' : 'data',
      members: [i],
      depth: i === null ? 0 : 1,
      dataField: 0,
    })),
    colLines: [{ t: 'data', members: [], depth: 0, dataField: 0 }],
    dataFields: [{ name: 'Sum of Sales', field: 2, subtotal: 'sum' }],
    pageFields: [],
    filters: [],
    sourceSheet: 'Data',
    sourceRef: 'A1:C5',
    unsupported: [],
  })
}

/** From here on the rows stream in from the file. */
function stream(f: Fixture): void {
  const empty = { cells: [], rows: [], columns: [], merges: [], hyperlinks: [] }
  const rules = { conditionalFormats: [], dataValidations: [] }
  const progress = { indexingComplete: true, indexedThroughRow: 39 }
  const readWorkbookRange = async (at: object) => ({ ...at, ...empty, ...rules, ...progress })
  Object.assign(window, { desktopApi: { readWorkbookRange } })
  Object.assign(f.state, { formulaMode: false })
  f.state.flags.preloadComplete = false
  f.state.loadedRanges.clear()
}

/**
 * What a save writes and an Undo brings back, and how often a change was told of. A cell's content
 * is in the journal: the grid is drawn from that again whenever its rows stream in.
 */
function look(f: Fixture) {
  const { sheets, resources, ...book } = f.workbook.save()
  const layout = Object.values(sheets).map((sheet) => ({ ...sheet, cellData: null }))
  // the first look at a sheet's rules leaves an empty list of them
  const rules = JSON.stringify(resources).replace(/\\"[^"]+\\":\[\],?/g, '')
  const parts = [book, layout, rules, f.state.editJournal, isManualCalculation(f.runtime)]
  const holds = JSON.stringify(parts, (_key, held) =>
    held instanceof Map || held instanceof Set ? [...held] : held,
  )
  return { told: f.edits.count, holds }
}

/** Runs one operation as the AI does, and says what it changed or told outside its own writes. */
async function walk(op: Op, streaming: boolean, loading = false) {
  const f = opened()
  await fill(f)
  if (op === 'edit_pivot' || op === 'refresh_pivot' || op === 'delete_pivot') addPivot(f)
  await settle()
  if (streaming) stream(f)
  if (loading) {
    Object.assign(f.state.flags, { preloadComplete: false, preloadRunning: true })
    setTimeout(() => Object.assign(f.state.flags, { preloadComplete: true, preloadRunning: false }))
  }
  const pivotContext = () => ({
    ...f.refs,
    pivotEditContextRef: { current: null },
    slicers: [],
    timelines: [],
    setSlicers() {},
    setTimelines() {},
    openFieldPicker() {},
    setMessage() {},
    setPendingEdits: f.setPendingEdits,
    refreshLazyVisuals: () => {},
  })
  const start = look(f)
  let seen = start
  const wrong: string[] = []
  const compare = (when: string) => {
    const now = look(f)
    if (now.holds !== seen.holds) wrong.push(`${when} the workbook had changed`)
    if (now.told !== seen.told) wrong.push(`${when} a change had been told`)
    seen = now
  }
  const commit = <T>(write: () => T): T => {
    compare('before a write')
    const result = write()
    const now = look(f)
    if (now.holds !== seen.holds && now.told === seen.told) wrong.push('a write told nothing')
    seen = now
    return result
  }
  const outcome = await applyChangePlan(
    planFromOps([operation(op)], f.workbook, 'One operation'),
    { ...f.appContext(), pivotContext },
    {
      agentGuard: {
        assertCurrent() {},
        commit,
        ifAlone: (write) => (commit(write), true),
        landed() {},
      },
      images: new Map([
        ['picture.png', { dataUrl: '', mediaType: 'image/png', width: 8, height: 8 }],
      ]),
    },
  )
  // sparklines are drawn over the grid, which is not here
  clearTimeout(f.executorContext().sparklineTimerRef.current ?? undefined)
  compare('when it had ended')
  await settle()
  compare('a moment later')
  // a workbook that is still streaming in refuses some
  if (!outcome.ok) return streaming ? wrong : [outcome.reason ?? 'it was refused']
  const changed = seen.holds !== start.holds
  if (changed === CHANGES_NOTHING.includes(op)) wrong.push(`it changed the workbook: ${changed}`)
  return wrong
}

describe('the operations of a plan', () => {
  it('every operation changes the workbook and tells of it before its first wait', async () => {
    const ops = workbookOperationSchema.options.map((option) => option.shape.op.value)
    expect(Object.keys(EXAMPLES).sort()).toEqual([...ops].sort())
    const wrong: Record<string, string[]> = {}
    for (const op of ops)
      for (const streaming of [false, true]) {
        const found = await walk(op, streaming)
        if (found.length) wrong[`${op}${streaming ? ', streaming in' : ''}`] = found
      }
    expect(wrong).toEqual({})
  }, 240_000)

  it('a sheet deleted or copied while the workbook loads is a write of the plan after its wait', async () => {
    expect(await walk('delete_sheet', false, true)).toEqual([])
    expect(await walk('duplicate_sheet', false, true)).toEqual([])
  })
})

describe('a plan that grows too large for the history in a later part', () => {
  const plan = [
    { op: 'set_cell', sheetId: 'data', address: 'D1', value: 'Total' },
    { op: 'format_range', sheetId: 'data', range: 'D1:D1', format: { bold: true } },
    { op: 'set_formula', sheetId: 'data', address: 'H1', formula: '=A1*2' },
    { op: 'fill_range', sheetId: 'data', source: 'H1', target: 'I1:I60000' },
    { op: 'fill_range', sheetId: 'data', source: 'H1', target: 'J1:J60000' },
  ]
  /** The person types in A9, then the AI runs the plan and Undo run is pressed. */
  async function after(operations: object[]) {
    const f = opened()
    f.sheet().getSheet().getConfig().rowCount = 70_000
    f.sheet().getRange('A9').setValue('mine')
    await settle()
    await f.begin()
    const reply = await f.execute({ summary: 'Fill', operations })
    await f.end()
    const undone = await f.undo()
    await settle()
    const [mine, total] = ['A9', 'D1'].map((cell) => f.sheet().getRange(cell).getValue())
    return { said: JSON.stringify(reply), undone, mine, total }
  }

  it("stays whole and says so; Undo run leaves the person's last edit alone", async () => {
    const { said, ...rest } = await after(plan)
    expect(rest).toEqual({ undone: 'gone', mine: 'mine', total: 'Total' })
    expect(said).toContain('too large for the undo history')
  }, 120_000)

  it("failing after that, it says what stays and takes back nothing of the person's", async () => {
    const renamed = vi.spyOn(FWorksheet.prototype, 'setName').mockImplementation(() => {
      throw new Error('refused')
    })
    const rename = { op: 'rename_sheet', sheetId: 'data', name: 'AI' }
    const { said, ...rest } = await after([...plan, rename]).finally(() => renamed.mockRestore())
    expect(rest).toEqual({ undone: 'gone', mine: 'mine', total: 'Total' })
    expect(said).toContain('the committed part is too large for the undo history')
  }, 120_000)
})

it('a write of a plan that waits is refused', async () => {
  const f = opened()
  const renamed = vi
    .spyOn(FWorksheet.prototype, 'setName')
    .mockReturnValue(Promise.resolve() as never)
  await f.begin()
  const operations = [{ op: 'rename_sheet', sheetId: 'data', name: 'AI' }]
  const reply = await f.execute({ summary: 'Rename', operations })
  renamed.mockRestore()
  expect(JSON.stringify(reply)).toContain('A write inside commit() waits.')
})

describe('what the person does during a Goal Seek', () => {
  const plan = [
    { op: 'set_tab_color', sheetId: 'data', color: '#FF0000' },
    { op: 'goal_seek', sheetId: 'data', setCell: 'I7', toValue: 40, byCell: 'I6' },
  ]
  /** The AI's plan with the person's own number typed at `address` during the second guess. */
  async function during(address: string) {
    const f = opened()
    await f.begin()
    const going = f.execute({ summary: 'Seek', operations: plan })
    const guess = () => f.sheet().getRange('I6').getValue()
    while (guess() !== 2) await new Promise((resolve) => setTimeout(resolve))
    f.sheet().getRange(address).setValue(77)
    const reply = await going
    return { f, said: reply.ok ? '' : reply.message }
  }

  it('typed in another cell, it stays, and the changing cell gets its own number back', async () => {
    const { f, said } = await during('A9')
    expect(said).toContain('Data A9 77')
    expect(f.sheet().getRange('A9').getValue()).toBe(77)
    expect(f.sheet().getRange('I6').getValue()).toBe(1)
  })

  it('typed in the changing cell, it stays', async () => {
    const { f, said } = await during('I6')
    expect(said).toContain('Data I6 77')
    expect(f.sheet().getRange('I6').getValue()).toBe(77)
  })

  it('is an undo step of its own over what the AI had made, which Undo of the run leaves alone', async () => {
    const { f } = await during('A9')
    await f.end()
    expect(await f.undo()).toBe('gone')
    expect(f.sheet().getRange('A9').getValue()).toBe(77)
    await f.runtime.univerAPI.undo()
    await settle()
    expect(f.sheet().getRange('A9').getValue()).not.toBe(77)
    expect(f.sheet().getRange('I6').getValue()).toBe(1)
    expect(f.state.editJournal.pageSetup.get('data')?.tabColor).toBeTruthy()
    await f.runtime.univerAPI.undo()
    await settle()
    expect(f.sheet().getRange('I6').getValue()).toBe(1)
    expect(f.state.editJournal.pageSetup.get('data')?.tabColor).toBeFalsy()
  })
})
