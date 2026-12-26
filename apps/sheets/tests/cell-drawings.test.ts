// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Drawings in cells: the file's sparklines and pictures in cells
// stand where their cells went, on a copied sheet too, and no operation that moves values only is
// applied over a picture.
import { afterEach, beforeEach, expect, it } from 'vitest'
import { fileSparklinesNow } from '../src/renderer/moved-file-state'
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
  Object.assign(f.state.file.sheets[0]!, {
    sparklines: [{ type: 'line', cells: [{ cell: 'E4', sourceRef: 'Data!A4:C4' }] }],
  })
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

const lines = (sheetId = 'data') =>
  fileSparklinesNow(f.state, sheetId).flatMap(({ cells }) =>
    cells.map(({ cell, sourceRef }) => `${cell} ${sourceRef}`),
  )

it("the file's sparklines follow inserted rows, a cut block and a new name, and Undo", async () => {
  f.sheet().insertRowsBefore(0, 2)
  await settle()
  expect(lines()).toEqual(['E6 Data!A6:C6'])
  await command('sheet.command.move-range', {
    fromRange: { startRow: 5, endRow: 5, startColumn: 0, endColumn: 4 },
    toRange: { startRow: 9, endRow: 9, startColumn: 0, endColumn: 4 },
  })
  expect(lines()).toEqual(['E10 Data!A10:C10'])
  f.sheet().setName('Two words')
  await settle()
  expect(lines()).toEqual(["E10 'Two words'!A10:C10"])
  for (let step = 0; step < 3; step += 1) await command('univer.command.undo')
  expect(lines()).toEqual(['E4 Data!A4:C4'])
})

it('a copied sheet shows the sparklines and cell pictures of its source, read from its own cells', async () => {
  f.sheet().insertRowsBefore(0, 1)
  await settle()
  const known = f.workbook.getSheets().map((sheet) => sheet.getSheetId())
  await command('sheet.command.copy-sheet')
  const copy = f.workbook.getSheets().find((sheet) => !known.includes(sheet.getSheetId()))!
  const [id, name] = [copy.getSheetId(), copy.getSheetName()]
  expect(lines(id)).toEqual([`E5 '${name}'!A5:C5`])
  expect(cellImagesNow(f.state, id)).toEqual([{ id: 'image', row: 6, column: 0 }])
  // each goes its own way afterwards
  copy.insertRowsBefore(0, 1)
  await settle()
  expect(lines(id)).toEqual([`E6 '${name}'!A6:C6`])
  expect(lines()).toEqual(['E5 Data!A5:C5'])
  expect(cellImagesNow(f.state, id)).toEqual([{ id: 'image', row: 7, column: 0 }])
  expect(cellImagesNow(f.state, 'data')).toEqual([{ id: 'image', row: 6, column: 0 }])
})

it.each([
  { op: 'sortRange', range: 'A1:B8', byColumn: 'B', order: 'asc' },
  { op: 'sortRange', range: 'A1:B3000', byColumn: 'B', order: 'asc' },
  { op: 'removeDuplicates', range: 'A1:B8' },
  { op: 'moveRange', source: 'A1:B8', target: 'G1' },
  { op: 'copyRange', source: 'A1:B8', target: 'G1' },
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
  const free = await propose('source' in op ? { source: 'A1:B5' } : { range: 'A1:B5' })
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
