// SPDX-License-Identifier: Apache-2.0
// What the engine worker tells the editor when a workbook has opened: by sheet id, which of its
// sheets a save could not duplicate, and whether a save could change it at all
// (docs/spec/editors/spreadsheet.md, duplicated sheets and A refused workbook).
import { readFile } from 'node:fs/promises'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { sheetsTasks } from '../src/web/engine-tasks'
import { XlsxTestEngine } from './xlsx-wasm-engine'

const engine = new XlsxTestEngine()

const read = (fixture: string) =>
  readFile(new URL(`../../../fixtures/sheets/${fixture}`, import.meta.url))

async function problems(bytes: Uint8Array, sheets: [string, string][] = []) {
  const archive = await engine.archive()
  const context = {
    call: (command: string, ...args: unknown[]) =>
      (archive as unknown as Record<string, (...values: unknown[]) => unknown>)[command]!(...args),
    progress: () => {},
  }
  return sheetsTasks.saveProblems(context as never, bytes, sheets, false)
}

it('names the sheet with a PivotTable and none without', async () => {
  const pivot = await problems(await read('29-pivot-table.xlsx'), [
    ['sheet-1', 'Data'],
    ['sheet-2', 'Pivot'],
  ])
  expect([...pivot.copies]).toEqual([
    ['sheet-2', expect.stringContaining('Sheet "Pivot" carries PivotTables')],
  ])
  expect(await problems(await read('22-images-shapes.xlsx'), [['sheet-1', 'Pictures']])).toEqual({
    copies: new Map(),
    refused: false,
  })
})

it('says that no save can change a workbook whose package is damaged', async () => {
  const whole = unzipSync(await read('22-images-shapes.xlsx'))
  const { '_rels/.rels': _, ...rootless } = whole
  expect((await problems(zipSync(rootless))).refused).toBe(true)
  const rels = 'xl/_rels/workbook.xml.rels'
  const twice = strFromU8(whole[rels]!).replace(/<Relationship [^>]*\/>/, '$&$&')
  expect((await problems(zipSync({ ...whole, [rels]: strToU8(twice) }))).refused).toBe(true)
})
