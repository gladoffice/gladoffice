// SPDX-License-Identifier: Apache-2.0
// A reload re-installs the journal over the file's cells (applyJournalOverlay). A cell
// whose journal holds a formula and a style must keep its formula: a style-only write
// after the formula makes Univer's formula controller drop it.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEditJournal, recordSetRangeValues } from '../src/renderer/edit-journal'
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
})
