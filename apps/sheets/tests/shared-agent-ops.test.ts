// SPDX-License-Identifier: Apache-2.0
// The editor operations the dock and the harness reach through propose_operations
// (docs/spec/sheets-agent.md, Editor operations): each runs the editor's own command or
// store function, records what the save needs, and undoes with the run.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { value, workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
const fixture = (...args: Parameters<typeof workbookFixture>) => {
  const result = workbookFixture(...args)
  fixtures.push(result)
  return result
}
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
})
const run = (operations: Record<string, unknown>[], summary = 'Edit') => ({ summary, operations })
const journalCell = (f: ReturnType<typeof workbookFixture>, sheetId: string, key: string) =>
  f.state.editJournal.cells.get(sheetId)?.get(key)

describe('Paste Special through copy_range', () => {
  /** B1:C2 = [1, =B1*10] / ['x', bold 5]; the target E1:F2 holds italic 'old'. */
  function pasteFixture() {
    const f = fixture()
    const sheet = f.workbook.getSheetBySheetId('data')!
    sheet.getRange('B1:C2').setValues([
      [{ v: 1 }, { f: '=B1*10' }],
      [{ v: 'x' }, { v: 5, s: { bl: 1 } }],
    ])
    sheet.getRange('E1:F2').setValues([
      [
        { v: 'old', s: { it: 1 } },
        { v: 'old', s: { it: 1 } },
      ],
      [
        { v: 'old', s: { it: 1 } },
        { v: 'old', s: { it: 1 } },
      ],
    ])
    return { f, sheet }
  }

  it("paste 'values' writes computed values and keeps the target's formats", async () => {
    const { f, sheet } = pasteFixture()
    await vi.waitFor(() => expect(sheet.getRange('C1').getValue()).toBe(10))
    await f.begin()
    const result = value(
      await f.execute(
        run([
          {
            op: 'copy_range',
            sheetId: 'data',
            source: 'B1:C2',
            target: 'E1',
            paste: 'values',
          },
        ]),
      ),
    )
    expect(result.isError).not.toBe(true)
    expect(sheet.getRange('F1').getFormula()).toBe('')
    expect(sheet.getRange('F1').getValue()).toBe(10)
    expect(sheet.getRange('F2').getValue()).toBe(5)
    // formats stay the target's: italic, not the source's bold
    expect(sheet.getRange('F2').getCellStyleData()?.it).toBe(1)
    expect(sheet.getRange('F2').getCellStyleData()?.bl).not.toBe(1)
    expect(journalCell(f, 'data', '0:5')).toMatchObject({ value: 10 })
    expect(journalCell(f, 'data', '0:5')?.formula).toBeUndefined()
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(sheet.getRange('F1').getValue()).toBe('old')
  })

  it("paste 'formulas' shifts formulas and keeps the target's formats", async () => {
    const { f, sheet } = pasteFixture()
    await f.begin()
    value(
      await f.execute(
        run([
          {
            op: 'copy_range',
            sheetId: 'data',
            source: 'B1:C2',
            target: 'E1',
            paste: 'formulas',
          },
        ]),
      ),
    )
    expect(sheet.getRange('F1').getFormula()).toBe('=E1*10')
    expect(sheet.getRange('F2').getCellStyleData()?.it).toBe(1)
    expect(journalCell(f, 'data', '0:5')?.formula).toBe('=E1*10')
  })

  it("paste 'formats' replaces the target's formats and keeps its contents", async () => {
    const { f, sheet } = pasteFixture()
    await f.begin()
    value(
      await f.execute(
        run([
          {
            op: 'copy_range',
            sheetId: 'data',
            source: 'B1:C2',
            target: 'E1:F2',
            paste: 'formats',
          },
        ]),
      ),
    )
    expect(sheet.getRange('F2').getValue()).toBe('old')
    expect(sheet.getRange('F2').getCellStyleData()?.bl).toBe(1)
    // an unformatted source cell resets the target to the default format
    expect(sheet.getRange('E1').getCellStyleData()?.it).not.toBe(1)
    expect(journalCell(f, 'data', '1:5')).toMatchObject({ styleReset: true, style: { bold: true } })
    expect(journalCell(f, 'data', '0:4')).toMatchObject({ styleReset: true })
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(sheet.getRange('F2').getCellStyleData()?.it).toBe(1)
    expect(sheet.getRange('F2').getCellStyleData()?.bl).not.toBe(1)
  })

  it('transpose turns source rows into target columns', async () => {
    const { f, sheet } = pasteFixture()
    await f.begin()
    value(
      await f.execute(
        run([
          { op: 'copy_range', sheetId: 'data', source: 'B1:C2', target: 'H1', transpose: true },
        ]),
      ),
    )
    expect(sheet.getRange('H1').getValue()).toBe(1)
    expect(sheet.getRange('I1').getValue()).toBe('x')
    // C1 (=B1*10) lands on H2 and shifts by its own offset
    expect(sheet.getRange('H2').getFormula()).toBe('=G2*10')
    expect(sheet.getRange('I2').getValue()).toBe(5)
    expect(journalCell(f, 'data', '1:7')?.formula).toBe('=G2*10')
  })

  it('a transposed target range must have the swapped size', async () => {
    const { f } = pasteFixture()
    await f.begin()
    const result = value(
      await f.execute(
        run([
          {
            op: 'copy_range',
            sheetId: 'data',
            source: 'B1:C3',
            target: 'H1:I3',
            transpose: true,
          },
        ]),
      ),
    )
    expect(result.isError).toBe(true)
    expect(result.output).toContain('rows and columns swapped')
  })
})

describe('remove_duplicates', () => {
  function dataFixture(full = true) {
    const f = fixture(full)
    const sheet = f.workbook.getSheetBySheetId('data')!
    sheet.getRange('A1:C5').setValues([
      [{ v: 'Name' }, { v: 'Day' }, { v: 'Qty' }],
      [{ v: 'Ann' }, { v: 45000, t: 2 }, { v: 1 }],
      [{ v: 'ann' }, { v: 45000, t: 2 }, { v: 1 }],
      [{ v: 'Bob' }, { v: 45001, t: 2 }, { v: 2 }],
      [{ v: 'Ann' }, { v: 45002, t: 2 }, { v: 3 }],
    ])
    return { f, sheet }
  }

  it('keeps the first of each row, moves kept rows up and clears the rest', async () => {
    const { f, sheet } = dataFixture()
    await f.begin()
    const result = value(
      await f.execute(
        run([{ op: 'remove_duplicates', sheetId: 'data', range: 'A1:C5', hasHeader: true }]),
      ),
    )
    expect(result.isError).not.toBe(true)
    expect(result.output).toContain('removed 1 duplicate row(s)')
    expect(sheet.getRange('A3').getValue()).toBe('Bob')
    // the moved date keeps its number, not its display text
    expect(sheet.getRange('B3').getCellDatas()[0]?.[0]?.v).toBe(45001)
    expect(sheet.getRange('A5').getValue()).toBeFalsy()
    expect(journalCell(f, 'data', '2:0')).toMatchObject({ value: 'Bob' })
    expect(journalCell(f, 'data', '4:0')).toMatchObject({ hasValue: true, value: null })
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(sheet.getRange('A3').getValue()).toBe('ann')
    expect(sheet.getRange('A5').getValue()).toBe('Ann')
  })

  it('compares only the chosen columns', async () => {
    const { f, sheet } = dataFixture()
    await f.begin()
    const result = value(
      await f.execute(
        run([
          {
            op: 'remove_duplicates',
            sheetId: 'data',
            range: 'A1:C5',
            hasHeader: true,
            columns: ['A'],
          },
        ]),
      ),
    )
    expect(result.output).toContain('removed 2 duplicate row(s)')
    expect(sheet.getRange('A2:A3').getValues()).toEqual([['Ann'], ['Bob']])
  })

  it('needs the whole workbook loaded', async () => {
    const { f, sheet } = dataFixture(false)
    await f.begin()
    const result = value(
      await f.execute(run([{ op: 'remove_duplicates', sheetId: 'data', range: 'A1:C5' }])),
    )
    expect(result.isError).toBe(true)
    expect(result.output).toContain('whole workbook loaded')
    expect(sheet.getRange('A3').getValue()).toBe('ann')
  })
})
