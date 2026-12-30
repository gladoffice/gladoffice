// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Pivot cells: a new pivot's report filters stand above its body.
import { afterAll, afterEach, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { applyAiPivotAdd } from '../src/renderer/workbook-ops'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
afterEach(() => f.dispose())

it('a pivot with report filters starts at its target cell, the body below them', async () => {
  f = await editWorkbook(client, madeWorkbook())
  applyAiPivotAdd(f.runtime, f.state, {
    op: 'add_pivot',
    sheetId: 'data',
    sourceRange: 'A1:D10',
    targetCell: 'G1',
    rowFields: '10',
    pageFields: [{ field: '11', item: '21' }, '12'],
    values: [{ field: '13', agg: 'sum', numFmt: '0.0' }],
  } as Parameters<typeof applyAiPivotAdd>[2])
  const shown = f.worksheet.getRange('G1:H6').getValues()
  expect(shown.map((row) => row.map((value) => value && String(value)))).toEqual([
    ['11', '21'],
    ['12', '(All)'],
    [null, null],
    ['10', 'Sum of 13'],
    ['20', '23.0'],
    ['Grand Total', '23.0'],
  ])
  const { parts } = await f.saved()
  expect(parts['xl/pivotTables/pivotTable1.xml']).toMatch(
    /<location ref="G4:H6" [^>]*rowPageCount="2" colPageCount="1"\/>/,
  )
})
