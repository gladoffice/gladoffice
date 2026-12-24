// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, duplicated sheets: the engine worker tells the editor, by
// sheet id, which of the file's sheets a save could not duplicate.
import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { sheetsTasks } from '../src/web/engine-tasks'
import { XlsxTestEngine } from './xlsx-wasm-engine'

const engine = new XlsxTestEngine()

async function problems(fixture: string, sheets: [string, string][]) {
  const bytes = await readFile(new URL(`../../../fixtures/sheets/${fixture}`, import.meta.url))
  const archive = await engine.archive()
  const context = {
    call: (command: string, ...args: unknown[]) =>
      (archive as unknown as Record<string, (...values: unknown[]) => unknown>)[command]!(...args),
    progress: () => {},
  }
  return sheetsTasks.copyProblems(context as never, bytes, sheets, false)
}

it('names the sheet with a PivotTable and none without', async () => {
  const pivot = await problems('29-pivot-table.xlsx', [
    ['sheet-1', 'Data'],
    ['sheet-2', 'Pivot'],
  ])
  expect([...pivot]).toEqual([
    ['sheet-2', expect.stringContaining('Sheet "Pivot" carries PivotTables')],
  ])
  expect(await problems('22-images-shapes.xlsx', [['sheet-1', 'Pictures']])).toEqual(new Map())
})
