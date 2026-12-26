// SPDX-License-Identifier: Apache-2.0
// How an AI plan lands (docs/spec/sheets-agent.md, Edits and undo): alignment maps to the
// grid's own values and a plan that fails part-way leaves the workbook as it was.
import { afterEach, expect, it, vi } from 'vitest'
import { FRange } from '@univerjs/sheets/facade'
import { AI_UNDO_CELL_BUDGET, aiBulkUndoGate } from '../src/renderer/univer-state'
import { value, workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
const fixture = () => {
  const result = workbookFixture()
  fixtures.push(result)
  return result
}
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
  vi.restoreAllMocks()
})
const run = (operations: Record<string, unknown>[]) => ({ summary: 'Edit', operations })
// Univer's HorizontalAlign: LEFT 1, CENTER 2, RIGHT 3
const RIGHT = 3

it('formatRange aligns right and a null alignment clears it', async () => {
  const f = fixture()
  const sheet = f.workbook.getSheetBySheetId('data')!
  await f.begin()
  const aligned = value(
    await f.execute(
      run([
        { op: 'formatRange', sheetId: 'data', range: 'A1', format: { horizontalAlign: 'right' } },
      ]),
    ),
  )
  expect(aligned.isError).not.toBe(true)
  expect(sheet.getRange('A1').getCellStyleData()?.ht).toBe(RIGHT)
  const cleared = value(
    await f.execute(
      run([{ op: 'formatRange', sheetId: 'data', range: 'A1', format: { horizontalAlign: null } }]),
    ),
  )
  expect(cleared.isError).not.toBe(true)
  expect(sheet.getRange('A1').getCellStyleData()?.ht ?? null).toBeNull()
})

it('a plan that fails part-way leaves the workbook unchanged and says so', async () => {
  const f = fixture()
  const sheet = f.workbook.getSheetBySheetId('data')!
  await f.begin()
  vi.spyOn(FRange.prototype, 'setFontWeight').mockImplementation(() => {
    throw new Error('Simulated grid failure')
  })
  const result = value(
    await f.execute(
      run([
        { op: 'setCell', sheetId: 'data', address: 'B1', value: 'written' },
        { op: 'formatRange', sheetId: 'data', range: 'A1', format: { bold: true } },
      ]),
    ),
  )
  expect(result.isError).toBe(true)
  expect(result.output).toContain('Simulated grid failure')
  expect(result.output).toContain('the workbook is UNCHANGED')
  expect(result.mutated).toBe(false)
  expect(sheet.getRange('B1').getValue() ?? null).toBeNull()
  expect(f.state.editJournal.cells.get('data')?.get('0:1')?.value ?? null).toBeNull()
  await f.end()
  expect(await f.undo()).toBe('gone')
  await f.runtime.univerAPI.redo()
  expect(sheet.getRange('B1').getValue()).toBeNull()
})

it('a run with a plan too large for the undo history is not said to be undone, and its other plan stays too', async () => {
  const f = fixture()
  const sheet = f.workbook.getSheetBySheetId('data')!
  const write = async (address: string) =>
    value(
      await f.execute(run([{ op: 'setCell', sheetId: 'data', address, value: `in ${address}` }])),
    )
  await f.begin()
  expect((await write('B1')).isError).not.toBe(true)
  const setValues = FRange.prototype.setValues
  vi.spyOn(FRange.prototype, 'setValues').mockImplementation(function (this: FRange, values) {
    aiBulkUndoGate.cells = AI_UNDO_CELL_BUDGET
    return setValues.call(this, values)
  })
  expect((await write('B2')).output).toContain('too large for the undo history')
  await f.end()
  expect(await f.undo()).toBe('gone')
  expect(['B1', 'B2'].map((cell) => sheet.getRange(cell).getValue())).toEqual(['in B1', 'in B2'])
})

it('a plan too large for the undo history that fails part-way says the part before the failure stayed and Undo will not revert it', async () => {
  // sheets-agent.md, Edits and undo: only a batch the undo history dropped keeps its part
  const f = fixture()
  const sheet = f.workbook.getSheetBySheetId('data')!
  await f.begin()
  // the first write carries the batch past the undo budget, as a very large write would
  const setValues = FRange.prototype.setValues
  vi.spyOn(FRange.prototype, 'setValues').mockImplementation(function (this: FRange, values) {
    aiBulkUndoGate.cells = AI_UNDO_CELL_BUDGET
    return setValues.call(this, values)
  })
  vi.spyOn(FRange.prototype, 'setFontWeight').mockImplementation(() => {
    throw new Error('Simulated grid failure')
  })
  const result = value(
    await f.execute(
      run([
        { op: 'setCell', sheetId: 'data', address: 'B1', value: 'written' },
        { op: 'formatRange', sheetId: 'data', range: 'A1', format: { bold: true } },
      ]),
    ),
  )
  expect(result.isError).toBe(true)
  expect(result.output).toContain('Simulated grid failure')
  expect(result.output).toContain('MID-BATCH')
  expect(result.output).toContain('too large for the undo history — ⌘Z will NOT revert it')
  expect(result.output).not.toContain('UNCHANGED')
  expect(result.output).not.toContain('one undo step')
  expect(sheet.getRange('B1').getValue()).toBe('written')
})

it('a run continued under the same id undoes all its edits in one step', async () => {
  const f = fixture()
  const sheet = f.workbook.getSheetBySheetId('data')!
  await f.begin()
  value(await f.execute(run([{ op: 'setCell', sheetId: 'data', address: 'B1', value: 'one' }])))
  await f.end()
  // Continue: the dock sends the next turn under the same run id
  await f.begin()
  value(await f.execute(run([{ op: 'setCell', sheetId: 'data', address: 'B2', value: 'two' }])))
  await f.end()
  expect(await f.undo()).toBe('undone')
  expect(sheet.getRange('B1').getValue() ?? null).toBeNull()
  expect(sheet.getRange('B2').getValue() ?? null).toBeNull()
})
