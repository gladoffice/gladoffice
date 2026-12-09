// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A format taken off a cell (Univer's remove.numfmt, from an Undo or from General chosen)
// through the App's own journal listener: the save writes the format the grid then shows
// (docs/spec/editors/spreadsheet.md, Region › the edit journal).
import { afterEach, expect, it } from 'vitest'
import { UniverSheetsNumfmtPlugin } from '@univerjs/sheets-numfmt'
import '@univerjs/sheets-numfmt/facade'
import { toSaveEdits } from '../src/renderer/edit-journal'
import { ribbonOpsFixture } from './ribbon-ops-harness'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
afterEach(() => fixtures.splice(0).forEach((f) => f.dispose()))

/** A1 holds 2 in the file's `0.00`, installed as a window load does (not an edit). */
function fileCell() {
  const f = ribbonOpsFixture(true, (univer) => univer.registerPlugin(UniverSheetsNumfmtPlugin))
  fixtures.push(f)
  f.sheet()
    .getSheet()
    .getCellMatrix()
    .setValue(0, 0, { v: 2, s: { n: { pattern: '0.00' } } })
  return f
}

const savedFormat = (f: ReturnType<typeof fileCell>, row = 0) =>
  toSaveEdits(f.state.editJournal).find((edit) => edit.row === row && edit.column === 0)?.style
    ?.numberFormat

it("General chosen on a file's formatted cell saves General", () => {
  const f = fileCell()
  f.sheet().getRange('A1:B40').setNumberFormat('')
  expect(f.sheet().getRange('A1').getDisplayValue()).toBe('2')
  expect(savedFormat(f)).toBe('General')
  // only the cells the grid holds, not every cell of the range
  expect(toSaveEdits(f.state.editJournal)).toHaveLength(1)
})

it("an Undo of a format on a file's formatted cell saves the file's format", async () => {
  const f = fileCell()
  f.sheet().getRange('A1').setNumberFormat('0%')
  expect(savedFormat(f)).toBe('0%')
  await f.runtime.univerAPI.undo()
  expect(f.sheet().getRange('A1').getDisplayValue()).toBe('2.00')
  expect(savedFormat(f)).toBe('0.00')
})

it("a format taken off a cell in a formatted column saves the column's", () => {
  const f = fileCell()
  const worksheet = f.sheet().getSheet()
  worksheet.getColumnManager().setColumnStyle(0, { n: { pattern: '0.0' } })
  worksheet.getCellMatrix().setValue(1, 0, { v: 3, s: { n: { pattern: 'm/d/yyyy' } } })
  f.sheet().getRange('A2').setNumberFormat('')
  expect(savedFormat(f, 1)).toBe('0.0')
})
