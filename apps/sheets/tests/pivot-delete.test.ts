// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, A new PivotTable: deleting one, new or the file's.
import { readChartAxes } from '@gladoffice/sheets-core/chart-axes'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { strToU8, zipSync } from 'fflate'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { applyChangePlan, planFromOps } from '../src/renderer/op-executor'
import type { PivotFieldPicker, SlicerUiState } from '../src/renderer/panel-models'
import {
  handleCreateSlicer,
  handleOpenSlicerPicker,
  handleRefreshPivot,
  type PivotActionContext,
} from '../src/renderer/pivot-actions'
import { recordChartEdit } from '../src/renderer/edit-journal-visuals'
import { sheetPivots } from '../src/renderer/sheet-pivots'
import { t } from '../src/renderer/i18n/locale'
import { handleInsertChart, type VisualActionContext } from '../src/renderer/visual-actions'
import type { WorkbookFile } from '../src/shared/desktop-api'
import { readPivot } from '../src/web/pivot-reading'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { settle } from './ribbon-ops-harness'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())

const PIVOT = 'xl/pivotTables/pivotTable1.xml'
const CACHE = 'xl/pivotCache/pivotCacheDefinition1.xml'
const CHART = 'xl/charts/chart1.xml'
const CLEAR = 'sheet.command.clear-selection-content'
let f: Awaited<ReturnType<typeof editWorkbook>>
let slicers: readonly SlicerUiState[]
let picker: PivotFieldPicker

const pivotContext = (): PivotActionContext => ({
  univerRef: f.refs.univerRef,
  lazyWorkbookRef: f.refs.lazyWorkbookRef,
  pivotEditContextRef: { current: null },
  slicers,
  setSlicers: (update) => void (slicers = update(slicers)),
  timelines: [],
  setTimelines: () => {},
  openFieldPicker: (_kind, opened) => void (picker = opened),
  setMessage: () => {},
  setPendingEdits: () => {},
  refreshLazyVisuals: () => {},
})
const open = async (bytes: Uint8Array) => {
  f = await editWorkbook(client, bytes)
  f.ribbon.pivotContext = pivotContext
  slicers = []
}
const cells = (at: string) => f.worksheet.getRange(at).getValues().flat()
const clear = async (at: string) => {
  f.select(at)
  // what the Delete key runs
  await f.command(CLEAR)
}
const left = async () => {
  const { parts } = await f.saved()
  return Object.keys(parts).filter((name) => /pivot/i.test(name))
}

/** Sum of Sales by Region at F1 of the sheet that holds its source, A1:B3. */
beforeEach(async () => {
  await open(madeWorkbook())
  f.worksheet.getRange('A1:B3').setValues([
    ['Region', 'Sales'],
    ['East', 1],
    ['West', 4],
  ])
  await f.runOps([
    {
      op: 'add_pivot',
      sheetId: 'data',
      sourceRange: 'A1:B3',
      targetCell: 'F1',
      rowFields: ['Region'],
      values: [{ field: 'Sales', agg: 'sum' }],
    },
  ])
  await settle()
  expect(cells('G4')).toEqual([5])
})
afterEach(() => {
  f.dispose()
  vi.unstubAllGlobals()
})

/** The PivotTable of the saved file, opened again; `change` gives parts of it another text. */
const reopen = async (
  change: (parts: Record<string, string>) => Record<string, string> = () => ({}),
) => {
  const { parts } = await f.saved()
  const files = Object.entries({ ...parts, ...change(parts) })
  const bytes = zipSync(Object.fromEntries(files.map(([name, text]) => [name, strToU8(text)])))
  f.dispose()
  await open(bytes)
  const file = await client.open<WorkbookFile>(bytes)
  await readChartAxes(file.visuals, (paths) => client.readEntries(bytes, paths))
  f.state.file.visuals.push(...file.visuals.map((one) => ({ ...one, sheetId: 'data' })))
  await client.close(file.sessionId)
  const definition = await readPivot(client, bytes, { path: PIVOT, cachePath: CACHE }, false)
  f.state.pivotDefinitions.set(PIVOT, definition)
  f.state.file.sheets[0]!.pivotTables[0]!.name = definition.name
}
const insertChart = async () => {
  f.select('G2')
  const visuals = { ...f.ribbon.visualContext(), pivotContext } as unknown as VisualActionContext
  await handleInsertChart(visuals, 'column')
}
/** The stored values of a chart part's series: its name, categories and values. */
const points = (xml: string) =>
  [.../<c:ser>[\s\S]*<\/c:ser>/.exec(xml)![0].matchAll(/<c:v>([^<]*)/g)].map(([, text]) => text)
const VALUES = ['Sum of Sales', 'East', 'West']

it('Delete over a whole new PivotTable takes it with its slicer and its chart, as one step', async () => {
  const before = cells('F1:G4')
  await insertChart()
  await handleOpenSlicerPicker(pivotContext())
  expect(handleCreateSlicer(pivotContext(), picker, 0)).toBeNull()
  await settle()
  const chart = () => f.state.editJournal.visualAdds[0]!.chart!.pivotTable
  const there = () => [sheetPivots(f.state, 'data').length, slicers.length, chart()]
  const all = there()
  expect(all).toEqual([1, 1, expect.any(String)])

  f.worksheet.getRange('E2').setValue('beside')
  await clear('E1:H9')
  expect(there()).toEqual([0, 0, undefined])
  expect(cells('E1:H9').every((value) => value === null)).toBe(true)
  const { parts } = await f.saved()
  expect(Object.keys(parts).filter((name) => /pivot|slicer/i.test(name))).toEqual([])
  expect(parts[CHART]).not.toContain('pivot')
  expect(points(parts[CHART]!)).toEqual([...VALUES, '1', '4'])
  expect(parts[CHART]).not.toContain('<c:f>')

  await f.command('univer.command.undo')
  expect(there()).toEqual(all)
  expect(cells('F1:G4')).toEqual(before)
  expect(cells('E2')).toEqual(['beside'])
  await f.command('univer.command.redo')
  expect(there()).toEqual([0, 0, undefined])
  expect(cells('E1:H9').every((value) => value === null)).toBe(true)
})

it('one of the file is out of the saved file, and its rows can then go in the same save', async () => {
  await reopen()
  f.select('F2')
  // what a refresh left for the save is not written into a PivotTable that is gone
  expect(handleRefreshPivot(pivotContext())).toBeNull()
  await settle()
  await clear('F1:G4')
  expect(sheetPivots(f.state, 'data')).toEqual([])
  expect(await left()).toEqual([])
  await f.command('univer.command.undo')
  expect(sheetPivots(f.state, 'data')).toHaveLength(1)
  expect(await left()).toContain(PIVOT)
  await f.command('univer.command.redo')
  await f.runOps([{ op: 'delete_rows', sheetId: 'data', row: 2, count: 1 }])
  await settle()
  expect(cells('A2')).toEqual(['West'])
  expect(await left()).toEqual([])
})

it('the rows of one of the file can go after it, and both come back', async () => {
  await reopen()
  const before = cells('F1:G4')
  await clear('F1:G4')
  await f.runOps([{ op: 'delete_rows', sheetId: 'data', row: 1, count: 4 }])
  await settle()
  expect(await left()).toEqual([])
  await f.command('univer.command.undo')
  await f.command('univer.command.undo')
  expect(cells('F1:G4')).toEqual(before)
  const { parts } = await f.saved()
  expect(parts[PIVOT]).toContain('ref="F1:G4"')
})

it('a PivotChart of the file keeps its values, on screen and in the file', async () => {
  await insertChart()
  await reopen()
  const shown = () => f.state.file.visuals[0]!.chart!
  const before = shown()
  expect(before.pivotSource).toBeDefined()
  await clear('F1:G4')
  await settle()
  expect(shown().pivotSource).toBeUndefined()
  expect(shown().series[0]).toMatchObject({ values: [1, 4], categories: ['East', 'West'] })
  expect(shown().series[0]!.valuesRef).toBeUndefined()
  const { parts } = await f.saved()
  expect(parts[CHART]).not.toMatch(/pivot|<c:f>/)
  expect(points(parts[CHART]!)).toEqual([...VALUES, '1', '4'])
  await f.command('univer.command.undo')
  expect(shown()).toEqual(before)
  const again = await f.saved()
  expect(again.parts[CHART]).toContain('<c:pivotSource>')
})

it('a PivotChart of the file keeps both levels of its categories, on screen and in the file', async () => {
  await insertChart()
  const level = (...labels: string[]) =>
    `<c:lvl>${labels.map((text, at) => `<c:pt idx="${at}"><c:v>${text}</c:v></c:pt>`).join('')}</c:lvl>`
  await reopen((parts) => ({
    [CHART]: parts[CHART]!.replace(
      /<c:cat>[\s\S]*?<\/c:cat>/,
      '<c:cat><c:multiLvlStrRef><c:f>Data!$E$2:$F$3</c:f><c:multiLvlStrCache><c:ptCount val="2"/>' +
        `${level('East', 'West')}${level('Europe')}</c:multiLvlStrCache></c:multiLvlStrRef></c:cat>`,
    ),
  }))
  await clear('F1:G4')
  expect(f.state.file.visuals[0]!.chart!.series[0]).toMatchObject({
    categories: ['East', 'West'],
    categoryGroups: [{ label: 'Europe', start: 0, end: 2 }],
  })
  const { parts } = await f.saved()
  expect(points(parts[CHART]!)).toEqual([
    'Sum of Sales',
    'Europe - East',
    'Europe - West',
    '1',
    '4',
  ])
})

it('a PivotChart of the file keeps what the last refresh gave it', async () => {
  await insertChart()
  await reopen()
  const { valuesRef } = f.state.file.visuals[0]!.chart!.series[0]!
  expect(valuesRef).toBeDefined()
  // what the charts' sync records after a refresh (visual-edit-sync.ts)
  const series = [{ index: 0, values: [1, 9], valuesRef }]
  recordChartEdit(f.state.editJournal, CHART, { series })
  await clear('F1:G4')
  const { parts } = await f.saved()
  expect(parts[CHART]).not.toMatch(/pivot|<c:f>/)
  expect(points(parts[CHART]!)).toEqual([...VALUES, '1', '9'])
})

it('the cells beside its report filters stay', async () => {
  f.worksheet.getRange('A11:C13').setValues([
    ['Region', 'Rep', 'Sales'],
    ['East', 'Ann', 1],
    ['West', 'Bob', 4],
  ])
  const filtered = {
    op: 'add_pivot' as const,
    sheetId: 'data',
    sourceRange: 'A11:C13',
    targetCell: 'J1',
    rowFields: ['Rep'],
    pageFields: ['Region'],
    values: [
      { field: 'Sales', agg: 'sum' as const },
      { field: 'Sales', agg: 'count' as const },
    ],
  }
  await f.runOps([filtered])
  await settle()
  const at = sheetPivots(f.state, 'data')[1]!.outputRef
  expect(at).toMatch(/^J3:L/)
  f.worksheet.getRange('L1:L2').setValues([['mine'], ['too']])
  await clear(at)
  expect(cells('J1:L2')).toEqual([null, null, 'mine', null, null, 'too'])
  expect(cells('J3:L6').every((value) => value === null)).toBe(true)
  expect(sheetPivots(f.state, 'data')).toHaveLength(1)
})

it('one that a timeline of the file filters is not deleted', async () => {
  const rels = 'xl/_rels/workbook.xml.rels'
  await reopen((parts) => ({
    [rels]: parts[rels]!.replace(
      '</Relationships>',
      '<Relationship Id="rIdTimeline" Type="http://schemas.microsoft.com/office/2011/relationships/timelineCache" Target="timelineCaches/timelineCache1.xml"/>$&',
    ),
    'xl/timelineCaches/timelineCache1.xml':
      '<timelineCacheDefinition xmlns="http://schemas.microsoft.com/office/spreadsheetml/2010/11/main" name="NativeTimeline_Date" sourceName="Date">' +
      `<pivotTables><pivotTable tabId="1" name="${/ name="([^"]*)"/.exec(parts[PIVOT]!)![1]}"/></pivotTables></timelineCacheDefinition>`,
  }))
  const before = cells('F1:G4')
  await clear('F1:G4')
  expect(f.messages.at(-1)).toBe(t('appPivotCellNoEdit'))
  expect((await run({ cell: 'G3' })).ok).toBe(false)
  expect(cells('F1:G4')).toEqual(before)
  expect(sheetPivots(f.state, 'data')).toHaveLength(1)
})

it('after a save, a new one can have its name', async () => {
  await reopen()
  const { name } = sheetPivots(f.state, 'data')[0]!
  await clear('F1:G4')
  const { bytes } = await f.saved()
  f.dispose()
  await open(bytes)
  const values = [{ field: 'Sales', agg: 'sum' as const }]
  const made = { sourceRange: 'A1:B3', targetCell: 'F1', rowFields: ['Region'], values }
  await f.runOps([{ op: 'add_pivot', sheetId: 'data', ...made }])
  await settle()
  const { parts } = await f.saved()
  expect(parts[PIVOT]).toContain(`name="${name}"`)
})

const run = async (at: object) => {
  const op = { op: 'delete_pivot', sheetId: 'data', ...at } as never
  const context = { ...f.executorContext(), pivotContext }
  return applyChangePlan(planFromOps([op], f.workbook, 'Delete'), context, { userFacing: true })
}

it('the assistant deletes by cell or name, and is told when there is none', async () => {
  const name = sheetPivots(f.state, 'data')[0]!.name!
  expect((await run({ cell: 'A1' })).ok).toBe(false)
  expect((await run({ name: 'Other' })).ok).toBe(false)
  expect((await run({ cell: 'G3' })).ok).toBe(true)
  expect(cells('F1:G4').every((value) => value === null)).toBe(true)
  await settle()
  await f.command('univer.command.undo')
  expect(cells('G4')).toEqual([5])
  expect((await run({ name: name.toUpperCase() })).ok).toBe(true)
  expect(await left()).toEqual([])
})
