// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Typed values and CSV files: what the assistant writes is no typing.
import { CellValueType } from '@univerjs/core'
import { useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { afterAll, afterEach, expect, it } from 'vitest'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
afterEach(() => useRegionFormats(undefined))

const TEXTS = ['1.5', '1,5', '1/2/2024', '31.12.2024', '12%', '2024-05-06', '1,234.5']
async function written(region: string | undefined) {
  useRegionFormats(region)
  const f = await editWorkbook(client, madeWorkbook())
  try {
    const plan = await f.runOps(
      TEXTS.map((value, at) => ({ op: 'set_cell', sheetId: 'data', address: `F${at + 1}`, value })),
    )
    expect(plan.ok).toBe(true)
    const config = f.worksheet.getSheet()
    return TEXTS.map((_, row) => {
      const cell = config.getCellRaw(row, 5)
      return [cell?.v, cell?.t]
    })
  } finally {
    f.dispose()
  }
}

it("the assistant's texts are read alike in every region", async () => {
  const english = await written('US')
  expect(english.slice(0, 2)).toEqual([
    [1.5, CellValueType.NUMBER],
    ['1,5', CellValueType.STRING],
  ])
  expect(await written('DE')).toEqual(english)
  expect(await written('JP')).toEqual(english)
})
