// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Drawings in cells: sparklines and pictures in cells stand where
// their cells went, on a copied sheet too, and the save has the added ones in the same places.
import { afterEach, beforeEach, expect, it } from 'vitest'
import { addedSparklinesNow, fileSparklinesNow } from '../src/renderer/moved-file-state'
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

const at = (row: number, column: number, endRow = row, endColumn = column) => ({
  startRow: row,
  endRow,
  startColumn: column,
  endColumn,
})
const command = async (id: string, params: object = {}) => {
  await f.runtime.univerAPI.executeCommand(id, {
    unitId: f.workbook.getId(),
    subUnitId: 'data',
    ...params,
  })
  await settle()
}
const undo = () => command('univer.command.undo')
const redo = () => command('univer.command.redo')
const lines = (
  groups: readonly { cells: readonly { cell: string; sourceRef: string }[] }[],
): string[] =>
  groups.flatMap(({ cells }) => cells.map(({ cell, sourceRef }) => `${cell} ${sourceRef}`))
const ofFile = (sheetId = 'data') => lines(fileSparklinesNow(f.state, sheetId))
const added = () => lines(addedSparklinesNow(f.state))

it("the file's sparklines follow inserted rows, a cut block and a new name, and Undo", async () => {
  f.sheet().insertRowsBefore(0, 2)
  await settle()
  expect(ofFile()).toEqual(['E6 Data!A6:C6'])
  await command('sheet.command.move-range', { fromRange: at(5, 0, 5, 4), toRange: at(9, 0, 9, 4) })
  expect(ofFile()).toEqual(['E10 Data!A10:C10'])
  f.sheet().setName('Two words')
  await settle()
  expect(ofFile()).toEqual(["E10 'Two words'!A10:C10"])
  for (let step = 0; step < 3; step += 1) await undo()
  expect(ofFile()).toEqual(['E4 Data!A4:C4'])
})

it('a sparkline goes with its deleted row', async () => {
  f.sheet().deleteRows(3, 1)
  await settle()
  expect(ofFile()).toEqual([])
})

it('an added sparkline is saved where the later moves took its cell, also after Undo and Redo', async () => {
  f.sheet().insertRowsBefore(0, 1)
  await settle()
  f.sheet().getRange('B2:D2').activate()
  await f.run('sparkline:line')
  expect(added()).toEqual(["E2 'Data'!$B$2:$D$2"])
  f.sheet().insertRowsBefore(0, 3)
  await settle()
  expect(added()).toEqual(["E5 'Data'!$B$5:$D$5"])
  await undo()
  await undo()
  expect(added()).toEqual([])
  await redo()
  await redo()
  expect(added()).toEqual(["E5 'Data'!$B$5:$D$5"])
})

const cut = (from: ReturnType<typeof at>, to: ReturnType<typeof at>, target = 'data') =>
  command('sheet.command.move-range', {
    fromRange: from,
    toRange: to,
    fromSubUnitId: 'data',
    toSubUnitId: target,
  })
const addAt = async (cells: string) => {
  f.sheet().getRange(cells).activate()
  await f.run('sparkline:line')
}
const chartAt = () =>
  f.state.editJournal.visualAdds.map(({ anchor, chart }) => [
    anchor.fromRow,
    anchor.fromColumn,
    chart?.series.map(({ valuesRef }) => valuesRef),
  ])

it.each<[string, () => unknown, string]>([
  ['an inserted row', () => f.sheet().insertRowsBefore(0, 1), "E7 'Data'!$B$7:$D$7"],
  ['a deleted row', () => f.sheet().deleteRows(0, 1), "E5 'Data'!$B$5:$D$5"],
  ['an inserted column', () => f.sheet().insertColumnsBefore(0, 1), "F6 'Data'!$C$6:$E$6"],
  ['a deleted column', () => f.sheet().deleteColumns(0, 1), "D6 'Data'!$A$6:$C$6"],
  ['its own deleted row', () => f.sheet().deleteRows(5, 1), ''],
  ['a cut', () => cut(at(5, 1, 5, 4), at(8, 1, 8, 4)), "E9 'Data'!$B$9:$D$9"],
])(
  'an added sparkline and %s, in either order, come back through Undo and Redo',
  async (_, move, moved) => {
    const drawn = () => [added(), chartAt()]
    const both = async (first: () => unknown, second: () => unknown) => {
      const states = [drawn()]
      for (const step of [first, second]) {
        await step()
        await settle()
        states.push(drawn())
      }
      for (let round = 0; round < 2; round += 1) {
        await undo()
        expect(drawn()).toEqual(states[1])
        await undo()
        expect(drawn()).toEqual(states[0])
        await redo()
        expect(drawn()).toEqual(states[1])
        await redo()
        expect(drawn()).toEqual(states[2])
      }
      await undo()
      await undo()
    }
    const add = () => addAt('B6:D6')
    await both(add, async () => {
      await move()
      await settle()
      expect(added()).toEqual(moved ? [moved] : [])
    })
    await both(move, async () => {
      await add()
      expect(added()).toEqual(["E6 'Data'!$B$6:$D$6"])
    })
    const chart = () =>
      f.runOps([
        {
          op: 'add_chart',
          sheetId: 'data',
          chartType: 'line',
          dataRange: 'B5:D6',
          anchorCell: 'G6',
        },
      ] as never)
    f.sheet()
      .getRange('B5:D6')
      .setValues([
        ['x', 'y', 'z'],
        [1, 2, 3],
      ])
    await chart()
    expect(chartAt()).toHaveLength(1)
    await undo()
    await both(chart, move)
    await both(move, chart)
  },
)

it('an added sparkline follows the delete of a row inserted before it, and its Undo', async () => {
  f.sheet().insertRowsBefore(0, 1)
  await settle()
  await addAt('B6:D6')
  f.sheet().deleteRows(0, 1)
  await settle()
  expect(added()).toEqual(["E5 'Data'!$B$5:$D$5"])
  await undo()
  expect(added()).toEqual(["E6 'Data'!$B$6:$D$6"])
})

it('an added sparkline deleted with its row comes back after a rename and a copy of the sheet', async () => {
  await addAt('B2:D3')
  f.sheet().deleteRows(1, 1)
  await settle()
  expect(added()).toEqual(["E2 'Data'!$B$2:$D$2"])
  f.sheet().setName('Two words')
  await settle()
  await command('sheet.command.copy-sheet')
  for (let step = 0; step < 3; step += 1) await undo()
  expect(added()).toEqual(["E2 'Data'!$B$2:$D$2", "E3 'Data'!$B$3:$D$3"])
})

it('a copied sheet shows the sparklines and cell pictures of its source, read from its own cells', async () => {
  f.sheet().getRange('B2:D2').activate()
  await f.run('sparkline:line')
  f.sheet().insertRowsBefore(0, 1)
  await settle()
  const known = f.workbook.getSheets().map((sheet) => sheet.getSheetId())
  await command('sheet.command.copy-sheet')
  const copy = f.workbook.getSheets().find((sheet) => !known.includes(sheet.getSheetId()))!
  const [id, name] = [copy.getSheetId(), copy.getSheetName()]
  const quoted = `'${name}'`
  expect(ofFile(id)).toEqual([`E5 ${quoted}!A5:C5`])
  expect(added()).toEqual(["E3 'Data'!$B$3:$D$3", `E3 ${quoted}!$B$3:$D$3`])
  expect(cellImagesNow(f.state, id)).toEqual([{ id: 'image', row: 6, column: 0 }])
  // each goes its own way afterwards
  copy.insertRowsBefore(0, 1)
  await settle()
  expect(ofFile(id)).toEqual([`E6 ${quoted}!A6:C6`])
  expect(ofFile()).toEqual(['E5 Data!A5:C5'])
  expect(added()).toEqual(["E3 'Data'!$B$3:$D$3", `E4 ${quoted}!$B$4:$D$4`])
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
