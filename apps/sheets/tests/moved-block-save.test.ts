// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Moved blocks: what belongs to the cells of a block
// follows them on the screen, in the save and back again with Undo. The moves are Univer's
// own commands through the App's journal listeners.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { UniverSheetsNotePlugin } from '@univerjs/preset-sheets-note'
import { applyWorkbookNotes, collectNoteStates } from '../src/renderer/univer-sync'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

let f: ReturnType<typeof ribbonOpsFixture>
beforeEach(() => {
  f = ribbonOpsFixture(true, (univer) => univer.registerPlugin(UniverSheetsNotePlugin))
})
afterEach(() => f.dispose())

const area = (a1: string) => {
  const { startRow, endRow, startColumn, endColumn } = f.sheet().getRange(a1).getRange()
  return { startRow, endRow, startColumn, endColumn }
}
const command = async (id: string, params: object = {}) => {
  const at = { unitId: f.workbook.getId(), subUnitId: 'data' }
  await f.runtime.univerAPI.executeCommand(id, { ...at, ...params })
  await settle()
}
const move = (from: string, to: string) =>
  command('sheet.command.move-range', { fromRange: area(from), toRange: area(to) })
const undo = () => command('univer.command.undo')

describe('notes of a moved block', () => {
  beforeEach(() => {
    const comments = [
      { row: 1, column: 1, author: 'Ann', text: 'check this one' },
      { row: 7, column: 1, author: 'Ben', text: 'in the way' },
    ]
    for (const sheet of f.state.file.sheets)
      Object.assign(sheet, { comments: sheet.id === 'data' ? comments : [] })
    applyWorkbookNotes(f.runtime, f.state.file)
  })
  const notes = () =>
    collectNoteStates(f.runtime, f.state)[0]?.notes.map((note) => [
      note.row,
      note.column,
      note.author,
      note.text,
    ])

  it('are saved where they moved, over the notes that were there, and back with Undo', async () => {
    expect(notes()).toBeUndefined()
    await move('A1:B3', 'A7:B9')
    expect(notes()).toEqual([[7, 1, 'Ann', 'check this one']])
    await undo()
    expect(notes()).toHaveLength(2)
    expect(notes()).toContainEqual([1, 1, 'Ann', 'check this one'])
    expect(notes()).toContainEqual([7, 1, 'Ben', 'in the way'])
  })

  it('are saved with the row a sort or an inserted row gave them', async () => {
    await command('sheet.command.reorder-range', {
      range: area('A1:B3'),
      order: { 0: 1, 1: 0, 2: 2 },
    })
    expect(notes()).toContainEqual([0, 1, 'Ann', 'check this one'])
    f.sheet().insertRowsBefore(0, 2)
    await settle()
    expect(notes()).toContainEqual([2, 1, 'Ann', 'check this one'])
    expect(notes()).toContainEqual([9, 1, 'Ben', 'in the way'])
  })
})
