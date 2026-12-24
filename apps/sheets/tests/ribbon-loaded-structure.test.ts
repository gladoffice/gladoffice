// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Ribbon edits on an opened file (an imported workbook has lazy state): each command
// builds workbook DSL ops and runs them through runOps -> the shared executor
// (op-executor/execute-op.ts). The grid, the edit journal the save writes from, and
// Undo must all agree (docs/spec/editors.md, Spreadsheet; sheets-agent.md, Editor
// operations).
import { afterEach, describe, expect, it } from 'vitest'
import { toSaveStructuralOps } from '../src/renderer/edit-journal-structure'
import { toSavePageSetupStates } from '../src/renderer/edit-journal'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
const fixture = () => {
  const f = ribbonOpsFixture()
  fixtures.push(f)
  return f
}
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
})

const values = (f: ReturnType<typeof ribbonOpsFixture>, a1: string) =>
  f
    .sheet()
    .getRange(a1)
    .getValues()
    .map((row) => row.map((cell) => cell ?? null))

/** A1:C3 = 1..9 by rows. */
function grid(f: ReturnType<typeof ribbonOpsFixture>) {
  f.sheet()
    .getRange('A1:C3')
    .setValues([
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
    ])
}

const undo = async (f: ReturnType<typeof ribbonOpsFixture>) => {
  await f.runtime.univerAPI.undo()
  await settle()
}

describe('rows and columns at the selection on an opened file', () => {
  it('insert-row-here inserts above the active row, journals the insert and undoes', async () => {
    const f = fixture()
    grid(f)
    f.select('B2')
    await f.run('insert-row-here')
    expect(f.applied).toEqual([[{ op: 'insert_rows', sheetId: 'data', row: 2, count: 1 }]])
    expect(values(f, 'A1:C4')).toEqual([
      [1, 2, 3],
      [null, null, null],
      [4, 5, 6],
      [7, 8, 9],
    ])
    expect(toSaveStructuralOps(f.state.editJournal)).toEqual([
      { sheetId: 'data', kind: 'insert-rows', index: 1, count: 1 },
    ])
    await undo(f)
    expect(values(f, 'A1:C3')).toEqual([
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
    ])
    expect(toSaveStructuralOps(f.state.editJournal)).toEqual([])
  })

  it('delete-row-here removes the active row, journals the delete and undoes', async () => {
    const f = fixture()
    grid(f)
    f.select('C2')
    await f.run('delete-row-here')
    expect(values(f, 'A1:C2')).toEqual([
      [1, 2, 3],
      [7, 8, 9],
    ])
    expect(toSaveStructuralOps(f.state.editJournal)).toEqual([
      { sheetId: 'data', kind: 'remove-rows', index: 1, count: 1 },
    ])
    await undo(f)
    expect(values(f, 'A2:C2')).toEqual([[4, 5, 6]])
    expect(toSaveStructuralOps(f.state.editJournal)).toEqual([])
  })

  it('insert-col-here inserts left of the active column, journals it and undoes', async () => {
    const f = fixture()
    grid(f)
    f.select('B1')
    await f.run('insert-col-here')
    expect(f.applied).toEqual([[{ op: 'insert_cols', sheetId: 'data', column: 'B', count: 1 }]])
    expect(values(f, 'A1:D1')).toEqual([[1, null, 2, 3]])
    expect(toSaveStructuralOps(f.state.editJournal)).toEqual([
      { sheetId: 'data', kind: 'insert-cols', index: 1, count: 1 },
    ])
    await undo(f)
    expect(values(f, 'A1:C1')).toEqual([[1, 2, 3]])
  })

  it('delete-col-here removes the active column, journals it and undoes', async () => {
    const f = fixture()
    grid(f)
    f.select('C3')
    await f.run('delete-col-here')
    expect(values(f, 'A1:C3')).toEqual([
      [1, 2, null],
      [4, 5, null],
      [7, 8, null],
    ])
    expect(toSaveStructuralOps(f.state.editJournal)).toEqual([
      { sheetId: 'data', kind: 'remove-cols', index: 2, count: 1 },
    ])
    await undo(f)
    expect(values(f, 'A1:C1')).toEqual([[1, 2, 3]])
    // nothing left to replay: the saved column is the file's own
    expect(toSaveStructuralOps(f.state.editJournal)).toEqual([])
  })

  it('delete-col-here deletes a column a formula reads, and Undo brings the formula back', async () => {
    const f = fixture()
    grid(f)
    const total = () => f.workbook.getSheetBySheetId('total')!.getRange('A1').getFormula()
    expect(total()).toBe('=Data!A1*2')
    f.select('A1')
    await f.run('delete-col-here')
    expect(values(f, 'A1:C1')).toEqual([[2, 3, null]])
    expect(toSaveStructuralOps(f.state.editJournal)).toHaveLength(1)
    await expect.poll(total).toContain('#REF!')
    await undo(f)
    expect(values(f, 'A1:C1')).toEqual([[1, 2, 3]])
    expect(total()).toBe('=Data!A1*2')
  })
})

describe('sheets and protection on an opened file', () => {
  it('insert-sheet adds the next free SheetN, journals it and undoes', async () => {
    const f = fixture()
    await f.run('insert-sheet')
    const names = () => f.workbook.getSheets().map((sheet) => sheet.getSheetName())
    expect(names()).toEqual(['Data', 'Total', 'Sheet1'])
    expect([...f.state.editJournal.sheets.added.values()].map((entry) => entry.name)).toEqual([
      'Sheet1',
    ])
    await undo(f)
    expect(names()).toEqual(['Data', 'Total'])
    // the save adds nothing: the added sheet is also journalled as removed
    const [added] = [...f.state.editJournal.sheets.added.keys()]
    expect(f.state.editJournal.sheets.removed.has(added!)).toBe(true)
  })

  it('sheet-protect protects the ACTIVE sheet for the save and a second click takes it back', async () => {
    const f = fixture()
    f.select('A1', 'total')
    await f.run('sheet-protect')
    expect(f.applied).toEqual([[{ op: 'protect_sheet', sheetId: 'total', protected: true }]])
    expect(f.state.editJournal.sheetProtection.get('total')).toBe(true)
    expect(f.state.editJournal.sheetProtection.has('data')).toBe(false)
    await f.run('sheet-protect')
    expect(f.applied.at(-1)).toEqual([{ op: 'protect_sheet', sheetId: 'total', protected: false }])
    // back to the file's own state: nothing left to write
    expect(f.state.editJournal.sheetProtection.get('total') ?? false).toBe(false)
  })

  it('workbook-protect locks the structure for the save and refuses a new sheet until unlocked', async () => {
    const f = fixture()
    await f.run('workbook-protect')
    expect(f.state.editJournal.workbookProtection.desired).toBe(true)
    await f.run('insert-sheet')
    expect(f.workbook.getSheets()).toHaveLength(2)
    await f.run('workbook-protect')
    expect(f.state.editJournal.workbookProtection.desired ?? false).toBe(false)
    await f.run('insert-sheet')
    expect(f.workbook.getSheets()).toHaveLength(3)
  })
})

describe('merge and freeze on an opened file', () => {
  it('merge:center merges the selection, centres the anchor, journals and undoes', async () => {
    const f = fixture()
    grid(f)
    f.select('A1:B2')
    await f.run('merge:center')
    expect(
      f
        .sheet()
        .getMergedRanges()
        .map((range) => range.getA1Notation()),
    ).toEqual(['A1:B2'])
    expect(f.sheet().getRange('A1').getHorizontalAlignment()).toBe('center')
    expect(toSaveStructuralOps(f.state.editJournal)).toEqual([
      {
        sheetId: 'data',
        kind: 'merge-cells',
        range: { startRow: 0, endRow: 1, startColumn: 0, endColumn: 1 },
      },
    ])
    await undo(f)
    expect(f.sheet().getMergedRanges()).toEqual([])
    expect(toSaveStructuralOps(f.state.editJournal).at(-1)).toMatchObject({
      kind: 'unmerge-cells',
    })
  })

  it('merge:unmerge splits a merge and journals the unmerge', async () => {
    const f = fixture()
    grid(f)
    f.select('A1:B2')
    await f.run('merge:cells')
    expect(f.sheet().getMergedRanges()).toHaveLength(1)
    await f.run('merge:unmerge')
    expect(f.sheet().getMergedRanges()).toEqual([])
    expect(toSaveStructuralOps(f.state.editJournal).map((op) => op.kind)).toEqual([
      'merge-cells',
      'unmerge-cells',
    ])
  })

  it.each([
    ['freeze-top-row', 'C3', { ySplit: 1, xSplit: 0 }],
    ['freeze-first-col', 'C3', { ySplit: 0, xSplit: 1 }],
    ['freeze-here', 'C3', { ySplit: 2, xSplit: 2 }],
  ])('%s freezes the panes for the grid and the save, and undoes', async (command, at, split) => {
    const f = fixture()
    f.select(at)
    await f.run(command)
    expect(f.sheet().getFreeze()).toMatchObject(split)
    expect(
      toSavePageSetupStates(f.state.editJournal).find((entry) => entry.sheetId === 'data'),
    ).toMatchObject({
      frozenRows: split.ySplit,
      frozenColumns: split.xSplit,
    })
    await undo(f)
    expect(f.sheet().getFreeze()).toMatchObject({ ySplit: 0, xSplit: 0 })
    expect(
      toSavePageSetupStates(f.state.editJournal).find((entry) => entry.sheetId === 'data'),
    ).toMatchObject({
      frozenRows: 0,
      frozenColumns: 0,
    })
  })

  it('unfreeze removes frozen panes for the grid and the save', async () => {
    const f = fixture()
    f.select('C3')
    await f.run('freeze-here')
    await f.run('unfreeze')
    expect(f.sheet().getFreeze()).toMatchObject({ ySplit: 0, xSplit: 0 })
    expect(
      toSavePageSetupStates(f.state.editJournal).find((entry) => entry.sheetId === 'data'),
    ).toMatchObject({
      frozenRows: 0,
      frozenColumns: 0,
    })
  })
})
