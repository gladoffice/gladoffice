// SPDX-License-Identifier: Apache-2.0
// A reload re-installs the journal over the file's cells (applyJournalOverlay). A cell
// whose journal holds a formula and a style must keep its formula: a style-only write
// after the formula makes Univer's formula controller drop it.
import { CellValueType, ICommandService } from '@univerjs/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEditJournal, recordSetRangeValues, toSaveEdits } from '../src/renderer/edit-journal'
import { applyJournalOverlay } from '../src/renderer/univer-sync'
import { workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => fixtures.splice(0).forEach((entry) => entry.dispose()))

describe('applyJournalOverlay', () => {
  it('keeps a journaled formula that also carries a style', async () => {
    const f = workbookFixture()
    fixtures.push(f)
    const sheet = f.workbook.getSheetBySheetId('data')!
    sheet.getRange('B2:B3').setValues([[{ v: 1 }], [{ v: 2 }]])
    const journal = createEditJournal()
    recordSetRangeValues(journal, 'data', { 3: { 1: { f: '=SUM(B2:B3)', s: { bl: 1 } } } })
    recordSetRangeValues(journal, 'data', { 3: { 2: { v: 'x', s: { it: 1 } } } })
    applyJournalOverlay(sheet, journal, { startRow: 0, endRow: 9, startColumn: 0, endColumn: 5 })
    await vi.waitFor(() => expect(sheet.getRange('B4').getValue()).toBe(3))
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(sheet.getRange('B4').getFormula()).toBe('=SUM(B2:B3)')
    expect(sheet.getRange('B4').getCellStyleData()?.bl).toBe(1)
    expect(sheet.getRange('C4').getValue()).toBe('x')
    expect(sheet.getRange('C4').getCellStyleData()?.it).toBe(1)
  })

  it('keeps a text 007 text after a reload and on Save', () => {
    const f = workbookFixture()
    fixtures.push(f)
    const sheet = f.workbook.getSheetBySheetId('data')!
    const journal = createEditJournal()
    recordSetRangeValues(journal, 'data', { 1: { 1: { v: '007', t: CellValueType.FORCE_STRING } } })
    recordSetRangeValues(journal, 'data', { 1: { 1: { s: { bl: 1 } } } })
    applyJournalOverlay(sheet, journal, { startRow: 0, endRow: 9, startColumn: 0, endColumn: 5 })
    expect(sheet.getRange('B2').getValue()).toBe('007')
    expect(sheet.getRange('B2').getCellStyleData()?.bl).toBe(1)
    expect(toSaveEdits(journal)[0]?.value).toBe('007')
  })

  it('installs a window of journaled cells in one write, not one per cell', async () => {
    const f = workbookFixture()
    fixtures.push(f)
    const sheet = f.workbook.getSheetBySheetId('data')!
    const journal = createEditJournal()
    const cells: Record<number, Record<number, { f: string } | { v: number }>> = {}
    for (let row = 1; row < 31; row += 1) cells[row] = { 1: { v: row }, 2: { f: `=B${row + 1}*2` } }
    recordSetRangeValues(journal, 'data', cells)
    const commands = f.runtime.univer.__getInjector().get(ICommandService)
    let writes = 0
    const listener = commands.onCommandExecuted((command) => {
      if (command.id === 'sheet.mutation.set-range-values') writes += 1
    })
    applyJournalOverlay(sheet, journal, { startRow: 0, endRow: 39, startColumn: 0, endColumn: 9 })
    listener.dispose()
    expect(writes).toBe(1)
    await vi.waitFor(() => expect(sheet.getRange('C31').getValue()).toBe(60))
    expect(sheet.getRange('C2').getFormula()).toBe('=B2*2')
  })
})
