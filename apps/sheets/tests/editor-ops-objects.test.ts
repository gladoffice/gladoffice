// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/facade'
import { UniverSheetsTablePlugin } from '@univerjs/sheets-table'
import '@univerjs/sheets-table/facade'
import { UniverSheetsConditionalFormattingPlugin } from '@univerjs/preset-sheets-conditional-formatting'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type { WorkbookPivotDefinition } from '../src/shared/desktop-api'
import { applyChangePlan, planFromOps } from '../src/renderer/op-executor'
import { workbookAccessibility } from '../src/renderer/accessibility'
import { visualPresent } from '../src/renderer/visual-edit-sync'
import {
  toSaveTableAdds,
  toSaveVisualAdds,
  toSaveVisualEdits,
  toSaveSparklineAdds,
  toSaveEdits,
} from '../src/renderer/edit-journal'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

type Fixture = ReturnType<typeof ribbonOpsFixture>
const fixtures: Fixture[] = []
afterEach(() => fixtures.splice(0).forEach((f) => f.dispose()))
function fixture() {
  const f = ribbonOpsFixture(true, (univer) => {
    univer.registerPlugin(UniverSheetsFilterPlugin)
    univer.registerPlugin(UniverSheetsTablePlugin)
    univer.registerPlugin(UniverSheetsConditionalFormattingPlugin)
  })
  fixtures.push(f)
  return f
}
async function apply(f: Fixture, ...ops: WorkbookOperation[]) {
  const ctx = f.appContext()
  // The shared fixture wires charts and shapes but leaves pivots to the caller.
  ctx.pivotContext = () => ({
    ...f.refs,
    pivotEditContextRef: { current: null },
    slicers: [],
    timelines: [],
    setSlicers() {},
    setTimelines() {},
    openFieldPicker() {},
    setMessage: (message) => f.messages.push(message),
    setPendingEdits() {},
    refreshLazyVisuals: () => {},
  })
  const result = await applyChangePlan(planFromOps(ops, f.workbook, 'Object edit'), ctx, {
    userFacing: true,
  })
  await settle()
  return result
}
async function undo(f: Fixture) {
  await f.runtime.univerAPI.undo()
  await settle()
}
const rows = [
  ['Name', 'Region', 'Sales'],
  ['a', 'West', 10],
  ['b', 'East', 20],
  ['c', 'West', 30],
]
async function tableFixture() {
  const f = fixture()
  f.sheet().getRange('A1:C4').setValues(rows)
  expect(
    await apply(f, { op: 'add_table', sheetId: 'data', range: 'A1:C4', name: 'Sales' }),
  ).toMatchObject({ ok: true })
  expect(f.workbook.getTableInfoByName('Sales')?.range).toEqual({
    startRow: 0,
    endRow: 3,
    startColumn: 0,
    endColumn: 2,
  })
  return f
}
const tableSave = (f: Fixture) => toSaveTableAdds(f.state.editJournal)
const liveTable = (f: Fixture) => f.workbook.getTableInfoByName('Sales')

it('delete_table removes a session table from the live sheet and save but keeps its cells', async () => {
  const f = await tableFixture()
  expect(await apply(f, { op: 'delete_table', sheetId: 'data', tableName: 'Sales' })).toMatchObject(
    { ok: true },
  )
  expect(tableSave(f)).toEqual([])
  expect(f.sheet().getRange('A1:C4').getValues()).toEqual(rows)
  expect(liveTable(f)).toBeUndefined()
})

it('delete_table undo restores the table definition and cells for the live sheet and save', async () => {
  const f = await tableFixture()
  const before = structuredClone(tableSave(f))
  expect(await apply(f, { op: 'delete_table', sheetId: 'data', tableName: 'Sales' })).toMatchObject(
    { ok: true },
  )
  expect(tableSave(f)).toEqual([])
  await undo(f)
  expect(tableSave(f)).toEqual(before)
  expect(liveTable(f)?.range).toEqual(before[0]!.area)
  expect(f.sheet().getRange('A1:C4').getValues()).toEqual(rows)
})

it('delete_table refuses a table from the file and leaves its live and saved state intact', async () => {
  const f = fixture()
  f.sheet().getRange('A1:C4').setValues(rows)
  await f
    .sheet()
    .addTable('FileSales', { startRow: 0, endRow: 3, startColumn: 0, endColumn: 2 }, 'file-sales')
  f.state.file.sheets[0]!.tables.push({
    name: 'FileSales',
    range: { startRow: 0, endRow: 3, startColumn: 0, endColumn: 2 },
    headerRowCount: 1,
    showRowStripes: true,
    showColumnStripes: false,
    columns: ['Name', 'Region', 'Sales'],
  })
  const before = f.workbook.getTableInfoByName('FileSales')
  const result = await apply(f, { op: 'delete_table', sheetId: 'data', tableName: 'FileSales' })
  expect(result).toMatchObject({ ok: false })
  expect(JSON.stringify(result)).toMatch(/table|Table/)
  expect(f.workbook.getTableInfoByName('FileSales')).toEqual(before)
  expect(f.sheet().getRange('A1:C4').getValues()).toEqual(rows)
  expect(tableSave(f)).toEqual([])
})

const tableCases = [
  {
    op: 'add_table_row',
    args: { row: 2, count: 1 },
    range: 'A1:C5',
    area: { endRow: 4, endColumn: 2 },
    columns: ['Name', 'Region', 'Sales'],
    expected: [rows[0], rows[1], [null, null, null], rows[2], rows[3]],
  },
  {
    op: 'delete_table_row',
    args: { row: 2, count: 1 },
    range: 'A1:C3',
    area: { endRow: 2, endColumn: 2 },
    columns: ['Name', 'Region', 'Sales'],
    expected: [rows[0], rows[1], rows[3]],
  },
  {
    op: 'add_table_column',
    args: { column: 2, count: 1, columnName: 'Units' },
    range: 'A1:D4',
    area: { endRow: 3, endColumn: 3 },
    columns: ['Name', 'Units', 'Region', 'Sales'],
    expected: [
      ['Name', 'Units', 'Region', 'Sales'],
      ['a', null, 'West', 10],
      ['b', null, 'East', 20],
      ['c', null, 'West', 30],
    ],
  },
  {
    op: 'delete_table_column',
    args: { column: 2, count: 1 },
    range: 'A1:B4',
    area: { endRow: 3, endColumn: 1 },
    columns: ['Name', 'Sales'],
    expected: [
      ['Name', 'Sales'],
      ['a', 10],
      ['b', 20],
      ['c', 30],
    ],
  },
] as const
it.each(tableCases.filter((entry) => entry.op !== 'add_table_column'))(
  '$op changes table bounds columns and cells in the live sheet and save',
  async (entry) => {
    const f = await tableFixture()
    expect(
      await apply(f, {
        op: entry.op,
        sheetId: 'data',
        tableName: 'Sales',
        ...entry.args,
      } as WorkbookOperation),
    ).toMatchObject({ ok: true })
    expect(f.sheet().getRange(entry.range).getValues()).toEqual(entry.expected)
    expect(tableSave(f)).toEqual([
      expect.objectContaining({
        area: { startRow: 0, startColumn: 0, ...entry.area },
        columnNames: entry.columns,
      }),
    ])
    expect(liveTable(f)?.range).toEqual({ startRow: 0, startColumn: 0, ...entry.area })
    expect(liveTable(f)?.columns.map((column) => column.displayName)).toEqual(entry.columns)
  },
)
it('add_table_column changes table bounds columns and cells in the live sheet and save', async () => {
  const f = await tableFixture()
  const entry = tableCases[2]
  expect(
    await apply(f, { op: entry.op, sheetId: 'data', tableName: 'Sales', ...entry.args }),
  ).toMatchObject({ ok: true })
  expect(f.sheet().getRange(entry.range).getValues()).toEqual(entry.expected)
  expect(tableSave(f)).toEqual([
    expect.objectContaining({
      area: { startRow: 0, startColumn: 0, ...entry.area },
      columnNames: entry.columns,
    }),
  ])
  expect(liveTable(f)?.range).toEqual({ startRow: 0, startColumn: 0, ...entry.area })
  expect(liveTable(f)?.columns.map((column) => column.displayName)).toEqual(entry.columns)
})

it.each(tableCases)(
  '$op undo restores table bounds columns and cells in the live sheet and save',
  async (entry) => {
    const f = await tableFixture()
    const before = structuredClone(tableSave(f))
    expect(
      await apply(f, {
        op: entry.op,
        sheetId: 'data',
        tableName: 'Sales',
        ...entry.args,
      } as WorkbookOperation),
    ).toMatchObject({ ok: true })
    expect(f.sheet().getRange(entry.range).getValues()).toEqual(entry.expected)
    await undo(f)
    expect(f.sheet().getRange('A1:C4').getValues()).toEqual(rows)
    expect(tableSave(f)).toEqual(before)
    expect(liveTable(f)?.range).toEqual(before[0]!.area)
    expect(liveTable(f)?.columns.map((column) => column.displayName)).toEqual([
      'Name',
      'Region',
      'Sales',
    ])
  },
)

it('set_filter refuses a range overlapping a live table without changing either save payload', async () => {
  const f = await tableFixture()
  const before = structuredClone(tableSave(f))
  const result = await apply(f, { op: 'set_filter', sheetId: 'data', range: 'A1:D4' })
  expect(result).toMatchObject({ ok: false })
  expect(JSON.stringify(result)).toMatch(/table/i)
  expect(f.sheet().getFilter()).toBeNull()
  expect(tableSave(f)).toEqual(before)
  expect(liveTable(f)?.range).toEqual(before[0]!.area)
})

async function shapeFixture() {
  const f = fixture()
  expect(
    await apply(f, {
      op: 'add_shape',
      sheetId: 'data',
      shapeType: 'rect',
      anchorCell: 'D5',
      text: 'Review',
      fillColor: '#123456',
    }),
  ).toMatchObject({ ok: true })
  return f
}
it('add_shape adds text fill and anchor to the live visual model and save and undo removes it', async () => {
  const f = await shapeFixture()
  const visual = f.state.editJournal.visualAdds[0]!
  expect(visual).toMatchObject({
    kind: 'shape',
    shapeType: 'rect',
    text: 'Review',
    fillColor: '#123456',
    anchor: { fromRow: 4, fromColumn: 3, toRow: 10, toColumn: 6 },
  })
  expect(visualPresent(f.state, visual.id)).toBe(true)
  expect(toSaveVisualAdds(f.state.editJournal)).toEqual([
    {
      sheetId: 'data',
      anchor: visual.anchor,
      shape: { shapeType: 'rect', text: 'Review', fillColor: '#123456' },
    },
  ])
  await undo(f)
  expect(visualPresent(f.state, visual.id)).toBe(false)
  expect(toSaveVisualAdds(f.state.editJournal)).toEqual([])
})

it('add_chart charts only the columns it names, and refuses one outside the range', async () => {
  const f = fixture()
  f.sheet()
    .getRange('A1:C3')
    .setValues([
      ['Region', 'Year', 'Sales'],
      ['West', 2025, 10],
      ['East', 2026, 20],
    ])
  const op = { op: 'add_chart', sheetId: 'data', chartType: 'column', dataRange: 'A1:C3' } as const
  const refused = await apply(f, { ...op, columns: ['A', 'D'] })
  expect(refused).toMatchObject({ ok: false })
  expect(JSON.stringify(refused)).toContain('column D lies outside the dataRange')
  expect(await apply(f, { ...op, columns: ['A', 'C'] })).toMatchObject({ ok: true })
  expect(f.state.editJournal.visualAdds[0]!.chart!.series).toMatchObject([
    { name: 'Sales', values: [10, 20], valuesRef: "'Data'!$C$2:$C$3" },
  ])
})

it('add_chart reads live source values into series references and the chart save payload with undo', async () => {
  const f = fixture()
  f.sheet()
    .getRange('A1:B3')
    .setValues([
      ['Region', 'Sales'],
      ['West', 10],
      ['East', 20],
    ])
  expect(
    await apply(f, {
      op: 'add_chart',
      sheetId: 'data',
      chartType: 'column',
      dataRange: 'A1:B3',
      title: 'Regional sales',
      anchorCell: 'D2',
    }),
  ).toMatchObject({ ok: true })
  const visual = f.state.editJournal.visualAdds[0]!
  const series = {
    name: 'Sales',
    categories: ['West', 'East'],
    values: [10, 20],
    categoriesRef: "'Data'!$A$2:$A$3",
    valuesRef: "'Data'!$B$2:$B$3",
  }
  expect(visualPresent(f.state, visual.id)).toBe(true)
  expect(visual).toMatchObject({
    kind: 'chart',
    anchor: { fromRow: 1, fromColumn: 3 },
    chart: {
      title: 'Regional sales',
      chartTypes: ['barChart'],
      series: [expect.objectContaining(series)],
    },
  })
  expect(toSaveVisualAdds(f.state.editJournal)).toEqual([
    {
      sheetId: 'data',
      anchor: visual.anchor,
      chart: expect.objectContaining({
        chartType: 'column',
        title: 'Regional sales',
        series: [expect.objectContaining(series)],
      }),
    },
  ])
  await undo(f)
  expect(visualPresent(f.state, visual.id)).toBe(false)
  expect(toSaveVisualAdds(f.state.editJournal)).toEqual([])
})

it('the assistant switches an added combo with undo and redo', async () => {
  const f = fixture()
  f.sheet()
    .getRange('A1:C4')
    .setValues([
      ['Region', 'Units', 'Cost'],
      ['West', 10, 7],
      ['East', 20, 8],
      ['South', 30, 9],
    ])
  await apply(f, { op: 'add_chart', sheetId: 'data', chartType: 'combo', dataRange: 'A1:C4' })
  const chartPath = f.state.editJournal.visualAdds[0]!.id
  const saved = () => toSaveVisualAdds(f.state.editJournal)[0]!.chart!.series
  const before = saved()
  await apply(f, { op: 'edit_chart', chartPath, switchRowColumn: true })
  const after = saved()
  expect(after).toMatchObject([
    { name: 'West', values: [10, 7], plot: 'barChart', secondaryAxis: false },
    { name: 'East', values: [20, 8], plot: 'lineChart', secondaryAxis: true },
    { name: 'South', values: [30, 9], plot: 'lineChart', secondaryAxis: true },
  ])
  await undo(f)
  expect(saved()).toEqual(before)
  await f.runtime.univerAPI.redo()
  expect(saved()).toEqual(after)
})

it('edit_shape updates text fill and anchor while preserving size in the live model and save', async () => {
  const f = await shapeFixture()
  const id = f.state.editJournal.visualAdds[0]!.id
  expect(
    await apply(f, {
      op: 'edit_shape',
      visualId: id,
      text: 'Approved',
      fillColor: '#ABCDEF',
      anchorCell: 'B2',
    }),
  ).toMatchObject({ ok: true })
  expect(f.state.editJournal.visualAdds[0]).toMatchObject({
    text: 'Approved',
    fillColor: '#ABCDEF',
    anchor: { fromRow: 1, fromColumn: 1, toRow: 7, toColumn: 4 },
  })
  expect(toSaveVisualAdds(f.state.editJournal)[0]).toMatchObject({
    shape: { text: 'Approved', fillColor: '#ABCDEF' },
    anchor: { fromRow: 1, fromColumn: 1, toRow: 7, toColumn: 4 },
  })
})
it('edit_shape undo restores the prior text fill and anchor in the live model and save', async () => {
  const f = await shapeFixture()
  const before = structuredClone(f.state.editJournal.visualAdds)
  const saved = toSaveVisualAdds(f.state.editJournal)
  expect(
    await apply(f, {
      op: 'edit_shape',
      visualId: before[0]!.id,
      text: 'Approved',
      fillColor: '#ABCDEF',
      anchorCell: 'B2',
    }),
  ).toMatchObject({ ok: true })
  expect(f.state.editJournal.visualAdds[0]?.text).toBe('Approved')
  await undo(f)
  expect(f.state.editJournal.visualAdds).toEqual(before)
  expect(toSaveVisualAdds(f.state.editJournal)).toEqual(saved)
})

it('delete_visual by id removes a session shape from the live model and save and undo restores it', async () => {
  const f = await shapeFixture()
  const before = structuredClone(f.state.editJournal.visualAdds)
  const saved = toSaveVisualAdds(f.state.editJournal)
  expect(await apply(f, { op: 'delete_visual', visualId: before[0]!.id })).toMatchObject({
    ok: true,
  })
  expect(visualPresent(f.state, before[0]!.id)).toBe(false)
  expect(f.state.editJournal.visualAdds).toEqual([])
  expect(toSaveVisualAdds(f.state.editJournal)).toEqual([])
  await undo(f)
  expect(visualPresent(f.state, before[0]!.id)).toBe(true)
  expect(f.state.editJournal.visualAdds).toEqual(before)
  expect(toSaveVisualAdds(f.state.editJournal)).toEqual(saved)
})

it('delete_visual by chart path marks the file drawing removed and undo restores it', async () => {
  const f = fixture()
  const visual = {
    id: 'file-chart-1',
    sheetId: 'data',
    kind: 'chart' as const,
    chartPath: 'xl/charts/chart1.xml',
    drawingPath: 'xl/drawings/drawing1.xml',
    drawingIndex: 0,
    anchor: {
      fromRow: 0,
      fromColumn: 3,
      toRow: 10,
      toColumn: 8,
      fromRowOffset: 0,
      fromColumnOffset: 0,
      toRowOffset: 0,
      toColumnOffset: 0,
    },
    chart: { title: 'File chart', chartTypes: ['barChart'], series: [] },
  }
  f.state.file.visuals.push(visual)
  expect(await apply(f, { op: 'delete_visual', visualId: visual.chartPath })).toMatchObject({
    ok: true,
  })
  expect(visualPresent(f.state, visual.id)).toBe(false)
  expect(toSaveVisualEdits(f.state.editJournal)).toEqual([
    { drawingPath: visual.drawingPath, drawingIndex: 0, remove: true },
  ])
  await undo(f)
  expect(visualPresent(f.state, visual.id)).toBe(true)
  expect(toSaveVisualEdits(f.state.editJournal)).toEqual([])
})

it('set_alt_text describes an added shape and a file picture, reaches the save and undoes', async () => {
  const f = await shapeFixture()
  const added = f.state.editJournal.visualAdds[0]!.id
  const { anchor } = f.state.editJournal.visualAdds[0]!
  const picture = {
    id: 'photo',
    sheetId: 'data',
    kind: 'image' as const,
    drawingPath: 'xl/drawings/drawing1.xml',
    drawingIndex: 0,
    anchor,
  }
  f.state.file.visuals.push(picture, { ...picture, id: 'part', drawingIndex: undefined })
  const found = () =>
    workbookAccessibility(f.runtime, f.state).map(({ rule, visualId }) => [rule, visualId])
  expect(found()).toContainEqual(['missing_alt_text', 'photo'])
  expect(
    await apply(
      f,
      { op: 'set_alt_text', visualId: 'photo', decorative: true },
      { op: 'set_alt_text', visualId: added, text: 'A note' },
    ),
  ).toMatchObject({ ok: true })
  expect(toSaveVisualEdits(f.state.editJournal)).toEqual([
    { drawingPath: picture.drawingPath, drawingIndex: 0, decorative: true },
  ])
  expect(toSaveVisualAdds(f.state.editJournal)[0]?.shape).toMatchObject({ altText: 'A note' })
  expect(found()).not.toContainEqual(['missing_alt_text', 'photo'])
  for (const visualId of ['part', 'nothing'])
    expect(await apply(f, { op: 'set_alt_text', visualId, text: 'A lake' })).toMatchObject({
      ok: false,
    })
  await undo(f)
  expect(toSaveVisualEdits(f.state.editJournal)).toEqual([])
  expect(found()).toContainEqual(['missing_alt_text', 'photo'])
})

it('add_sparkline records each host cell source reference type and color for the live model and save', async () => {
  const f = fixture()
  f.sheet()
    .getRange('A2:C3')
    .setValues([
      [1, 3, 2],
      [4, 2, 6],
    ])
  expect(
    await apply(f, {
      op: 'add_sparkline',
      sheetId: 'data',
      type: 'column',
      dataRange: 'A2:C3',
      targetCell: 'E2',
      color: '#123456',
    }),
  ).toMatchObject({ ok: true })
  const expected = {
    sheetId: 'data',
    type: 'column',
    color: '#123456',
    cells: [
      { cell: 'E2', sourceRef: "'Data'!$A$2:$C$2" },
      { cell: 'E3', sourceRef: "'Data'!$A$3:$C$3" },
    ],
  }
  expect(f.state.editJournal.sparklineAdds).toEqual([expect.objectContaining(expected)])
  expect(toSaveSparklineAdds(f.state.editJournal)).toEqual([expected])
  expect(f.sheet().getRange('A2:C3').getValues()).toEqual([
    [1, 3, 2],
    [4, 2, 6],
  ])
})
it('add_sparkline undo removes the sparkline group from the live model and save', async () => {
  const f = fixture()
  f.sheet()
    .getRange('A2:C3')
    .setValues([
      [1, 3, 2],
      [4, 2, 6],
    ])
  expect(
    await apply(f, { op: 'add_sparkline', sheetId: 'data', type: 'line', dataRange: 'A2:C3' }),
  ).toMatchObject({ ok: true })
  expect(f.state.editJournal.sparklineAdds).toHaveLength(1)
  await undo(f)
  expect(f.state.editJournal.sparklineAdds).toEqual([])
  expect(toSaveSparklineAdds(f.state.editJournal)).toEqual([])
  expect(f.sheet().getRange('A2:C3').getValues()).toEqual([
    [1, 3, 2],
    [4, 2, 6],
  ])
})

function pivotFixture() {
  const f = fixture()
  f.sheet()
    .getRange('A1:B4')
    .setValues([
      ['Region', 'Sales'],
      ['West', 10],
      ['East', 20],
      ['West', 30],
    ])
  f.sheet('total')
    .getRange('E1:F4')
    .setValues([
      ['Region', 'Sum of Sales'],
      ['West', 40],
      ['East', 20],
      ['Grand Total', 60],
    ])
  const definition: WorkbookPivotDefinition = {
    outputRef: 'E1:F4',
    firstDataRow: 1,
    firstDataCol: 1,
    fields: [
      { name: 'Region', sharedItems: ['West', 'East'] },
      { name: 'Sales', sharedItems: [] },
    ],
    fieldItems: [
      [
        { x: 0, hidden: false },
        { x: 1, hidden: false },
      ],
      [],
    ],
    rowFields: [0],
    colFields: [],
    rowLines: [
      { t: 'data', members: [0], depth: 1, dataField: 0 },
      { t: 'data', members: [1], depth: 1, dataField: 0 },
      { t: 'grand', members: [null], depth: 0, dataField: 0 },
    ],
    colLines: [{ t: 'data', members: [], depth: 0, dataField: 0 }],
    dataFields: [{ name: 'Sum of Sales', field: 1, subtotal: 'sum' }],
    pageFields: [],
    filters: [],
    sourceSheet: 'Data',
    sourceRef: 'A1:B4',
    unsupported: [],
  }
  const path = 'xl/pivotTables/pivotTable1.xml'
  const cachePath = 'xl/pivotCache/pivotCacheDefinition1.xml'
  const meta = f.state.file.sheets.find((s) => s.id === 'total')!
  meta.pivotTables.push({ path, cachePath, outputRef: 'E1:F4' })
  meta.pivotRanges.push({ startRow: 0, endRow: 3, startColumn: 4, endColumn: 5 })
  f.state.pivotDefinitions.set(path, definition)
  return { f, path, cachePath }
}
it('refresh_pivot recomputes changed source values in the live output and save and undo restores them', async () => {
  const { f, cachePath } = pivotFixture()
  f.sheet().getRange('B2').setValue(50)
  expect(await apply(f, { op: 'refresh_pivot', sheetId: 'total' })).toMatchObject({ ok: true })
  expect(f.sheet('total').getRange('F2:F4').getValues()).toEqual([[80], [20], [100]])
  expect(f.state.editJournal.pivotCacheRefresh.has(cachePath)).toBe(true)
  expect(toSaveEdits(f.state.editJournal)).toContainEqual(
    expect.objectContaining({ sheetId: 'total', row: 3, column: 5, value: 100 }),
  )
  await undo(f)
  expect(f.sheet('total').getRange('F2:F4').getValues()).toEqual([[40], [20], [60]])
  expect(toSaveEdits(f.state.editJournal)).toContainEqual(
    expect.objectContaining({ sheetId: 'total', row: 3, column: 5, value: 60 }),
  )
})
it('refresh_pivot grows output for a new category and records the relaid range for saving', async () => {
  const { f, path, cachePath } = pivotFixture()
  f.sheet()
    .getRange('A4:B4')
    .setValues([['North', 30]])
  expect(await apply(f, { op: 'refresh_pivot', sheetId: 'total' })).toMatchObject({ ok: true })
  expect(f.sheet('total').getRange('E1:F5').getValues()).toEqual([
    ['Region', 'Sum of Sales'],
    ['West', 10],
    ['East', 20],
    ['North', 30],
    ['Grand Total', 60],
  ])
  expect(f.state.pivotDefinitions.get(path)?.outputRef).toBe('E1:F5')
  expect(f.state.editJournal.pivotCacheRefresh.has(cachePath)).toBe(true)
  expect(f.state.editJournal.pivotRefreshUpdates.get(path)).toMatchObject({
    cachePath,
    sheetId: 'total',
    newOutputRef: 'E1:F5',
  })
  expect(toSaveEdits(f.state.editJournal)).toContainEqual(
    expect.objectContaining({ sheetId: 'total', row: 3, column: 4, value: 'North' }),
  )
})
it('refresh_pivot undo restores the prior pivot bounds definition and cache save bookkeeping', async () => {
  const { f, path, cachePath } = pivotFixture()
  const definition = structuredClone(f.state.pivotDefinitions.get(path))
  f.sheet()
    .getRange('A4:B4')
    .setValues([['North', 30]])
  expect(await apply(f, { op: 'refresh_pivot', sheetId: 'total' })).toMatchObject({ ok: true })
  expect(f.state.editJournal.pivotCacheRefresh.has(cachePath)).toBe(true)
  await undo(f)
  expect(f.sheet('total').getRange('E1:F4').getValues()).toEqual([
    ['Region', 'Sum of Sales'],
    ['West', 40],
    ['East', 20],
    ['Grand Total', 60],
  ])
  expect(f.state.pivotDefinitions.get(path)).toEqual(definition)
  expect(f.state.file.sheets.find((s) => s.id === 'total')!.pivotTables[0]?.outputRef).toBe('E1:F4')
  expect(f.state.editJournal.pivotRefreshUpdates.has(path)).toBe(false)
  expect(f.state.editJournal.pivotCacheRefresh.has(cachePath)).toBe(false)
})
