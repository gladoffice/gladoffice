// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { columnIndex } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { readChartAxes } from '@gladoffice/sheets-core/chart-axes'
import SelectDataDialog from '../src/chrome/panels/SelectDataDialog.svelte'
import { chartDialogTargetEcho } from '../src/renderer/app/chrome-echo'
import { applyChartEdit, readChartVector } from '../src/renderer/visual-edit-sync'
import type { WorkbookFile, WorkbookRangeResult } from '../src/shared/desktop-api'
import { click, mountChromePart } from './chrome-harness'
import { editWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
})
afterAll(() => client.dispose())
const combo = 'xl/charts/chart1.xml'
const single = 'xl/charts/chart3.xml'
const original = new Uint8Array(
  readFileSync(join(__dirname, '../../../fixtures/sheets/21-charts-combo-chartsheet.xlsx')),
)
let f: Awaited<ReturnType<typeof editWorkbook>>

async function open(bytes: Uint8Array) {
  const file = await client.open<WorkbookFile>(bytes)
  await readChartAxes(file.visuals, (paths) => client.readEntries(bytes, paths))
  return file
}

beforeEach(async () => {
  f = await editWorkbook(client, original)
  const file = await open(original)
  for (const visual of file.visuals)
    f.state.file.visuals.push(
      visual.sheetId === file.sheets[0]!.id ? { ...visual, sheetId: 'data' } : visual,
    )
  await client.close(file.sessionId)
})
afterEach(() => f.dispose())

async function selectData(editKey: string, action: 'rename' | 'reorder' | 'switch') {
  const kind = 'select-data'
  const target = chartDialogTargetEcho({ ...f.refs, chartDialog: { kind, editKey } })!
  const panel = mountChromePart(
    SelectDataDialog,
    { panel: { ...target, kind, element: null } },
    {
      actions: {
        readChartVector: (range) => readChartVector(f.visuals, editKey, range),
        editChart: (edit) => applyChartEdit(f.visuals, editKey, edit),
        closeChartPanel: () => panel.destroy(),
      },
    },
  )
  const card = panel.target
  if (action === 'rename') {
    const name = card.querySelector('input')!
    name.value = 'Web'
    name.dispatchEvent(new Event('input', { bubbles: true }))
  }
  if (action !== 'switch') {
    const up = card.querySelectorAll('[aria-label="Move Up"]')
    click(up[2]!)
    click(up[1]!)
  }
  const label = action === 'switch' ? 'Switch Row/Column' : 'OK'
  click([...card.querySelectorAll('button')].find((b) => b.textContent === label)!)
  await vi.waitFor(() =>
    expect(card.isConnected, card.querySelector('[role=alert]')?.textContent).toBe(false),
  )
}

async function reopen() {
  const { bytes } = await f.saved()
  const { sessionId, sheets, visuals } = await open(bytes)
  const { id, name, rowCount, columnCount } = sheets[0]!
  const { cells } = await client.readRange<WorkbookRangeResult>({
    sessionId,
    sheetId: id,
    range: { startRow: 0, endRow: rowCount - 1, startColumn: 0, endColumn: columnCount - 1 },
  })
  await client.close(sessionId)
  const column = (col: string) =>
    cells.filter((c) => c.column === columnIndex(col)).map((c) => c.value)
  const row = cells[0]!.row + 1
  const ref = (col: string) => `${name}!$${col}$${row + 1}:$${col}$${rowCount}`
  const linked = (col: string) => ({
    name: column(col)[0],
    nameRef: `${name}!$${col}$${row}`,
    values: column(col).slice(1),
    valuesRef: ref(col),
    categories: column('A').slice(1),
    categoriesRef: ref('A'),
  })
  const series = (path: string) => {
    const chart = visuals.find((v) => v.chartPath === path)!.chart!
    return chart.series.map((s) => ({
      ...s,
      nameRef: s.nameRef?.replaceAll("'", ''),
      valuesRef: s.valuesRef?.replaceAll("'", ''),
      categoriesRef: s.categoriesRef?.replaceAll("'", ''),
    }))
  }
  return { bytes, name, row, series, linked, column }
}

it('Select Data follows an inserted row in a combo and a single plot', async () => {
  f.worksheet.insertRowsBefore(0, 1)
  await selectData(combo, 'rename')
  await selectData(single, 'rename')
  const { row, series, linked } = await reopen()
  expect(row).toBe(2)
  const web = { ...linked('B'), name: 'Web', nameRef: undefined }
  expect(series(combo)).toMatchObject([linked('E'), web, linked('C')])
  expect(series(single)).toMatchObject([linked('D'), web, linked('C')])
})

it('Select Data follows a renamed sheet in a combo and a single plot', async () => {
  f.worksheet.setName('Sales')
  await selectData(combo, 'reorder')
  await selectData(single, 'reorder')
  const { name, series, linked } = await reopen()
  expect(name).toBe('Sales')
  expect(series(combo)).toMatchObject(['E', 'B', 'C'].map(linked))
  expect(series(single)).toMatchObject(['D', 'B', 'C'].map(linked))
})

it('an insertion moves the links of a reordered chart once', async () => {
  await selectData(combo, 'reorder')
  f.worksheet.insertRowsBefore(0, 1)
  const { row, series, linked } = await reopen()
  expect(row).toBe(2)
  expect(series(combo)).toMatchObject(['E', 'B', 'C'].map(linked))
})

it('Undo of an inserted row keeps the earlier chart edit', async () => {
  await selectData(combo, 'reorder')
  f.worksheet.insertRowsBefore(0, 1)
  await f.runtime.univerAPI.undo()
  const { row, series, linked } = await reopen()
  expect(row).toBe(1)
  expect(series(combo)).toMatchObject(['E', 'B', 'C'].map(linked))
})

it('undoing the chart edit and then the insertion leaves the original file', async () => {
  f.worksheet.insertRowsBefore(0, 1)
  await selectData(combo, 'rename')
  await f.runtime.univerAPI.undo()
  await f.runtime.univerAPI.undo()
  const { bytes, series, linked } = await reopen()
  expect(bytes).toEqual(original)
  expect(series(combo)).toMatchObject(['B', 'C', 'E'].map(linked))
})

it('a deleted source column keeps its cached series without linking to its neighbour', async () => {
  const values = f.worksheet.getRange('B2:B13').getRawValues().flat()
  f.worksheet.deleteColumns(1, 1)
  await selectData(combo, 'reorder')
  const { series, linked } = await reopen()
  expect(series(combo)).toMatchObject([
    linked('D'),
    { ...linked('B'), name: 'Online', nameRef: undefined, values, valuesRef: undefined },
    linked('B'),
  ])
})

it('Switch Row/Column reads the edited headers of a single plot', async () => {
  f.worksheet.getRange('C1').setValue('Shops')
  await selectData(single, 'switch')
  const { series, column } = await reopen()
  const data = ['B', 'C', 'D'].map(column)
  expect(series(single)).toMatchObject(
    column('A')
      .slice(1)
      .map((name, i) => ({
        name,
        categories: data.map((col) => col[0]),
        values: data.map((col) => col[i + 1]),
        nameRef: undefined,
        valuesRef: undefined,
        categoriesRef: undefined,
      })),
  )
})
