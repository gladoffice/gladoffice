// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Drawings in cells: a copied sheet shows the pictures in cells of
// its source, and no operation that moves values only is applied over one.
import { afterEach, beforeEach, expect, it } from 'vitest'
import { loadWorkbookVisuals } from '../src/renderer/visuals-loader'
import { cellImagesNow } from '../src/renderer/workbook-visuals/cell-images-now'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'
import { value } from './shared-agent-fixture'

let f: ReturnType<typeof ribbonOpsFixture>
beforeEach(() => {
  f = ribbonOpsFixture(true)
  // the test grid draws no element over a cell
  Object.assign(f.runtime.univerAPI, { registerComponent: () => ({ dispose() {} }) })
  Object.assign(f.sheet().constructor.prototype, { addFloatDomToRange: () => null })
  f.state.file.sheets[0]!.cellImages.push({ id: 'image', row: 5, column: 0 })
})
afterEach(() => f.dispose())

const command = async (id: string, params: object = {}) => {
  await f.runtime.univerAPI.executeCommand(id, {
    unitId: f.workbook.getId(),
    subUnitId: 'data',
    ...params,
  })
  await settle()
}

it('a copied sheet shows the cell pictures of its source', async () => {
  f.sheet().insertRowsBefore(0, 1)
  await settle()
  const known = f.workbook.getSheets().map((sheet) => sheet.getSheetId())
  await command('sheet.command.copy-sheet')
  const copy = f.workbook.getSheets().find((sheet) => !known.includes(sheet.getSheetId()))!
  const id = copy.getSheetId()
  expect(cellImagesNow(f.state, id)).toEqual([{ id: 'image', row: 6, column: 0 }])
  // each goes its own way afterwards
  copy.insertRowsBefore(0, 1)
  await settle()
  expect(cellImagesNow(f.state, id)).toEqual([{ id: 'image', row: 7, column: 0 }])
  expect(cellImagesNow(f.state, 'data')).toEqual([{ id: 'image', row: 6, column: 0 }])
})

it.each([
  { op: 'sortRange', range: 'A1:B8', byColumn: 'B', order: 'asc' },
  { op: 'sortRange', range: 'A1:B3000', byColumn: 'B', order: 'asc' },
  { op: 'removeDuplicates', range: 'A1:B8' },
  { op: 'moveRange', source: 'A1:B8', target: 'G1' },
])('the assistant is refused $op over a picture in a cell, however few cells', async (op) => {
  await loadWorkbookVisuals()
  await f.begin()
  const propose = async (range: object = {}) =>
    value(await f.execute({ summary: 'Edit', operations: [{ ...op, ...range, sheetId: 'data' }] }))
  const refused = await propose()
  expect(refused.isError).toBe(true)
  expect(refused.output).toContain('would lose the pictures placed in cells')
  expect(cellImagesNow(f.state, 'data')).toEqual([{ id: 'image', row: 5, column: 0 }])
  // beside the picture the values may move
  const free = await propose(op.op === 'moveRange' ? { source: 'A1:B5' } : { range: 'A1:B5' })
  expect(free.isError, free.output).not.toBe(true)
  await f.end()
})

it('Remove Duplicates over a picture in a cell changes nothing and says why', async () => {
  await loadWorkbookVisuals()
  f.sheet().getRange('A1:B8').activate()
  const before = f.sheet().getRange('A1:B8').getValues()
  await f.run('remove-duplicates:0')
  expect(f.messages.at(-1)).toContain('images placed in cells')
  expect(f.sheet().getRange('A1:B8').getValues()).toEqual(before)
})
