// SPDX-License-Identifier: Apache-2.0
// The editor operations the dock and the harness reach through propose_operations
// (docs/spec/sheets-agent.md, Editor operations): each runs the editor's own command or
// store function, records what the save needs, and undoes with the run.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CommandType, ICommandService } from '@univerjs/core'
import { journalRangeSnapshot, matrixBounds } from '../src/renderer/univer-sync'
import { toSaveEdits, toSavePageSetupStates } from '../src/renderer/edit-journal'
import { COLOR_SCHEMES } from '../src/renderer/themes'
import { isManualCalculation } from '../src/renderer/calc-options'
import { FFormula } from '@univerjs/engine-formula/facade'
import type { PivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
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

describe('Paste Special through copyRange', () => {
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
    // C1's formula has no result yet: the paste waits for the engine's
    expect(sheet.getRange('C1').getCellDatas()[0]?.[0]?.v ?? null).toBeNull()
    await f.begin()
    const result = value(
      await f.execute(
        run([
          {
            op: 'copyRange',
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

  it('convertToValues waits for a formula result the engine has not computed yet', async () => {
    const { f, sheet } = pasteFixture()
    expect(sheet.getRange('C1').getCellDatas()[0]?.[0]?.v ?? null).toBeNull()
    await f.begin()
    value(await f.execute(run([{ op: 'convertToValues', sheetId: 'data', range: 'C1' }])))
    expect(sheet.getRange('C1').getFormula()).toBe('')
    expect(sheet.getRange('C1').getValue()).toBe(10)
  })

  it("paste 'formulas' shifts formulas and keeps the target's formats", async () => {
    const { f, sheet } = pasteFixture()
    await f.begin()
    value(
      await f.execute(
        run([
          {
            op: 'copyRange',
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
            op: 'copyRange',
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

  it("paste 'formats' keeps the target's formulas and their values", async () => {
    const { f, sheet } = pasteFixture()
    sheet.getRange('E1:F1').setValues([
      [
        { f: '=B1+1', v: 2, s: { it: 1 } },
        { f: '=B1*3', v: 3, s: { it: 1 } },
      ],
    ])
    f.state.editJournal.cells.clear()
    await f.begin()
    value(
      await f.execute(
        run([
          { op: 'copyRange', sheetId: 'data', source: 'B2:C2', target: 'E1', paste: 'formats' },
        ]),
      ),
    )
    expect(sheet.getRange('E1').getFormula()).toBe('=B1+1')
    expect(sheet.getRange('F1').getFormula()).toBe('=B1*3')
    expect(sheet.getRange('E1').getValue()).toBe(2)
    expect(sheet.getRange('F1').getValue()).toBe(3)
    expect(sheet.getRange('F1').getCellStyleData()?.bl).toBe(1)
    expect(sheet.getRange('E1').getCellStyleData()?.it).not.toBe(1)
    // the save rewrites only the style: the file keeps both formulas
    const saved = toSaveEdits(f.state.editJournal).filter((edit) => edit.row === 0)
    expect(saved).toHaveLength(2)
    for (const edit of saved) {
      expect(edit).toMatchObject({ writeValue: false, styleReset: true })
      expect(edit.formula).toBeUndefined()
    }
    expect(saved.find((edit) => edit.column === 5)?.style).toMatchObject({ bold: true })
    // the formulas still follow their precedent after the paste and after its undo
    await f.end()
    sheet.getRange('B1').setValue(4)
    await vi.waitFor(() => expect(sheet.getRange('F1').getValue()).toBe(12))
    await f.runtime.univerAPI.undo()
    expect(await f.undo()).toBe('undone')
    expect(sheet.getRange('F1').getCellStyleData()?.it).toBe(1)
    expect(sheet.getRange('F1').getFormula()).toBe('=B1*3')
    sheet.getRange('B1').setValue(5)
    await vi.waitFor(() => expect(sheet.getRange('E1').getValue()).toBe(6))
  })

  it("paste 'formats' leaves the user's selection and merges outside the target alone", async () => {
    const { f, sheet } = pasteFixture()
    sheet.getRange('A10:B10').merge()
    sheet.getRange('A10:B10').activate()
    await f.begin()
    value(
      await f.execute(
        run([
          { op: 'copyRange', sheetId: 'data', source: 'B2:C2', target: 'E1', paste: 'formats' },
        ]),
      ),
    )
    expect(sheet.getRange('F1').getCellStyleData()?.bl).toBe(1)
    expect(sheet.getMergedRanges().map((range) => range.getA1Notation())).toEqual(['A10:B10'])
    expect(f.workbook.getActiveRange()?.getA1Notation()).toBe('A10:B10')
  })

  it('transpose turns source rows into target columns', async () => {
    const { f, sheet } = pasteFixture()
    await f.begin()
    value(
      await f.execute(
        run([{ op: 'copyRange', sheetId: 'data', source: 'B1:C2', target: 'H1', transpose: true }]),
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
            op: 'copyRange',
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

describe('removeDuplicates', () => {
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
        run([{ op: 'removeDuplicates', sheetId: 'data', range: 'A1:C5', hasHeader: true }]),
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
            op: 'removeDuplicates',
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
      await f.execute(run([{ op: 'removeDuplicates', sheetId: 'data', range: 'A1:C5' }])),
    )
    expect(result.isError).toBe(true)
    expect(result.output).toContain('whole workbook loaded')
    expect(sheet.getRange('A3').getValue()).toBe('ann')
  })
})

describe('textToColumns', () => {
  it('splits one column at the delimiter through the ribbon command', async () => {
    const f = fixture()
    const sheet = f.workbook.getSheetBySheetId('total')!
    sheet.getRange('B2:B4').setValues([[{ v: 'a,b,c' }], [{ v: 'plain' }], [{ v: 'x,y' }]])
    await f.begin()
    const result = value(
      await f.execute(
        run([{ op: 'textToColumns', sheetId: 'total', range: 'B2:B4', delimiter: 'comma' }]),
      ),
    )
    expect(result.isError).not.toBe(true)
    expect(sheet.getRange('B2:D2').getValues()).toEqual([['a', 'b', 'c']])
    expect(sheet.getRange('B3').getValue()).toBe('plain')
    expect(sheet.getRange('C4').getValue()).toBe('y')
    expect(journalCell(f, 'total', '1:3')).toMatchObject({ value: 'c' })
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(sheet.getRange('B2').getValue()).toBe('a,b,c')
    expect(sheet.getRange('C2').getValue()).toBeFalsy()
  })

  it('takes a custom one-character delimiter', async () => {
    const f = fixture()
    const sheet = f.workbook.getSheetBySheetId('data')!
    sheet.getRange('B1').setValue('1|2')
    await f.begin()
    value(
      await f.execute(
        run([
          {
            op: 'textToColumns',
            sheetId: 'data',
            range: 'B1:B1',
            delimiter: 'custom',
            custom: '|',
          },
        ]),
      ),
    )
    expect(sheet.getRange('C1').getValue()).toBe(2)
  })

  it('refuses a range wider than one column', async () => {
    const f = fixture()
    await f.begin()
    const result = value(
      await f.execute(
        run([{ op: 'textToColumns', sheetId: 'data', range: 'A1:B3', delimiter: 'comma' }]),
      ),
    )
    expect(result.isError).toBe(true)
    expect(result.output).toContain('splits one column')
  })
})

describe('insertCells and deleteCells', () => {
  /** As in the App: a range shift journals the moved cells like a drag-move. */
  const journalMoves =
    (f: { current?: ReturnType<typeof workbookFixture> }) => (commands: ICommandService) =>
      commands.onCommandExecuted((event) => {
        if (event.id !== 'sheet.mutation.move-range' || !f.current) return
        const move = event.params as {
          from: { subUnitId: string; value: unknown }
          to: { subUnitId: string; value: unknown }
        }
        for (const side of [move.from, move.to]) {
          const bounds = matrixBounds(side.value)
          if (bounds)
            journalRangeSnapshot(f.current.runtime, f.current.state, side.subUnitId, bounds)
        }
      })
  function shiftFixture() {
    const holder: { current?: ReturnType<typeof workbookFixture> } = {}
    const f = fixture(true, false, journalMoves(holder))
    holder.current = f
    const sheet = f.workbook.getSheetBySheetId('total')!
    sheet.getRange('A2:C3').setValues([
      [{ v: 'a' }, { v: 'b' }, { v: 'c' }],
      [{ v: 'd' }, { v: 'e' }, { v: 'f' }],
    ])
    return { f, sheet }
  }

  it('insertCells shifts the neighbours right on the op sheet', async () => {
    const { f, sheet } = shiftFixture()
    await f.begin()
    const result = value(
      await f.execute(
        run([{ op: 'insertCells', sheetId: 'total', range: 'B2:B2', shift: 'right' }]),
      ),
    )
    expect(result.isError).not.toBe(true)
    expect(sheet.getRange('A2:D2').getValues()).toEqual([['a', null, 'b', 'c']])
    expect(sheet.getRange('B3').getValue()).toBe('e')
    expect(journalCell(f, 'total', '1:3')).toMatchObject({ value: 'c' })
    expect(journalCell(f, 'total', '1:1')).toMatchObject({ hasValue: true, value: null })
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(sheet.getRange('A2:C2').getValues()).toEqual([['a', 'b', 'c']])
  })

  it('deleteCells shifts the cells below up', async () => {
    const { f, sheet } = shiftFixture()
    await f.begin()
    value(await f.execute(run([{ op: 'deleteCells', sheetId: 'total', range: 'B2', shift: 'up' }])))
    expect(sheet.getRange('B2').getValue()).toBe('e')
    expect(sheet.getRange('B3').getValue()).toBeFalsy()
    expect(sheet.getRange('A3').getValue()).toBe('d')
    expect(journalCell(f, 'total', '1:1')).toMatchObject({ value: 'e' })
  })

  it('cannot share a batch with cell edits', async () => {
    const { f } = shiftFixture()
    await f.begin()
    const result = value(
      await f.execute(
        run([
          { op: 'insertCells', sheetId: 'total', range: 'B2', shift: 'down' },
          { op: 'setCell', sheetId: 'total', address: 'B2', value: 1 },
        ]),
      ),
    )
    expect(result.isError).toBe(true)
    expect(result.output).toContain('separate batches')
  })
})

describe('groupRows, groupCols and subtotal', () => {
  it('groups rows into the outline the save writes, and undoes with the run', async () => {
    const f = fixture()
    await f.begin()
    const result = value(
      await f.execute(run([{ op: 'groupRows', sheetId: 'data', row: 2, count: 3 }])),
    )
    expect(result.isError).not.toBe(true)
    expect(f.state.editJournal.structuralOps.get('data')).toEqual([
      { kind: 'set-rows-outline', start: 1, end: 3, level: 1 },
    ])
    expect(f.state.outline.get('data')?.rows.get(2)?.level).toBe(1)
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(f.state.editJournal.structuralOps.get('data') ?? []).toEqual([])
    expect(f.state.outline.get('data')?.rows.get(2)).toBeUndefined()
  })

  it('hides a column group detail and marks the summary column collapsed', async () => {
    const f = fixture()
    const sheet = f.workbook.getSheetBySheetId('data')!
    await f.begin()
    value(
      await f.execute(
        run([
          { op: 'groupCols', sheetId: 'data', column: 'B', count: 2 },
          { op: 'groupCols', sheetId: 'data', column: 'B', count: 2, action: 'hide_detail' },
        ]),
      ),
    )
    expect(sheet.getSheet().getColVisible(1)).toBe(false)
    expect(sheet.getSheet().getColVisible(2)).toBe(false)
    expect(f.state.outline.get('data')?.cols.get(3)).toEqual({ level: 0, collapsed: true })
  })

  it('refuses to ungroup a span that is not grouped', async () => {
    const f = fixture()
    await f.begin()
    const result = value(
      await f.execute(
        run([{ op: 'groupRows', sheetId: 'data', row: 2, count: 2, action: 'ungroup' }]),
      ),
    )
    expect(result.isError).toBe(true)
    expect(result.output).toContain('nothing to ungroup')
  })

  it('subtotal inserts a total row per group and a grand total', async () => {
    const f = fixture()
    const sheet = f.workbook.getSheetBySheetId('data')!
    sheet.getRange('A1:B5').setValues([
      [{ v: 'Region' }, { v: 'Sales' }],
      [{ v: 'East' }, { v: 1 }],
      [{ v: 'East' }, { v: 2 }],
      [{ v: 'West' }, { v: 4 }],
      [{ v: 'West' }, { v: 8 }],
    ])
    await f.begin()
    const result = value(
      await f.execute(
        run([
          {
            op: 'subtotal',
            sheetId: 'data',
            range: 'A1:B5',
            groupBy: 'A',
            columns: ['B'],
            function: 'sum',
          },
        ]),
      ),
    )
    expect(result.isError).not.toBe(true)
    expect(result.output).toContain('2 group total row(s)')
    expect(sheet.getRange('A4').getValue()).toBe('East Total')
    expect(sheet.getRange('B4').getFormula()).toBe('=SUBTOTAL(9,$B$2:$B$3)')
    expect(sheet.getRange('A7').getValue()).toBe('West Total')
    expect(sheet.getRange('A8').getValue()).toBe('Grand Total')
    expect(sheet.getRange('B8').getFormula()).toBe('=SUBTOTAL(9,$B$2:$B$7)')
    expect(journalCell(f, 'data', '3:1')?.formula).toBe('=SUBTOTAL(9,$B$2:$B$3)')
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(sheet.getRange('A4').getValue()).toBe('West')
    expect(sheet.getRange('A6').getValue()).toBeFalsy()
  })
})

describe('protectWorkbook and setAllowEditRanges', () => {
  it('protectWorkbook records the structure lock for the save and undoes with the run', async () => {
    const f = fixture()
    await f.begin()
    const result = value(await f.execute(run([{ op: 'protectWorkbook', protected: true }])))
    expect(result.isError).not.toBe(true)
    expect(result.mutated).toBe(true)
    expect(f.state.editJournal.workbookProtection.desired).toBe(true)
    // the lock then refuses sheet lifecycle ops, as the ribbon's does
    const refused = value(await f.execute(run([{ op: 'addSheet', name: 'Extra' }])))
    expect(refused.isError).toBe(true)
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(f.state.editJournal.workbookProtection.desired).toBeNull()
  })

  it('refuses a workbook structure protected with a password', async () => {
    const f = fixture()
    ;(f.state.file as { workbookProtection?: unknown }).workbookProtection = {
      lockStructure: true,
      hasPassword: true,
    }
    await f.begin()
    const result = value(await f.execute(run([{ op: 'protectWorkbook', protected: false }])))
    expect(result.isError).toBe(true)
    expect(result.output).toContain('password')
  })

  it('nothing opens cells of a sheet protected with a password, and other formats go through', async () => {
    const f = fixture()
    f.state.sheetProtections.set('data', { protected: true, hasPassword: true })
    f.state.sheetProtectedRanges.set('data', [])
    await f.begin()
    const format = { op: 'formatRange', sheetId: 'data', range: 'A1' }
    for (const op of [
      { ...format, format: { locked: false } },
      { op: 'setAllowEditRanges', sheetId: 'data', ranges: [{ name: 'Inputs', range: 'B2:C9' }] },
    ]) {
      const result = value(await f.execute(run([op])))
      expect(result.isError).toBe(true)
      expect(result.output).toContain('protected with a password')
    }
    expect(f.state.sheetProtectedRanges.get('data')).toEqual([])
    const bold = value(await f.execute(run([{ ...format, format: { bold: true, locked: true } }])))
    expect(bold.isError).not.toBe(true)
  })

  it('setAllowEditRanges replaces the sheet ranges the save writes', async () => {
    const f = fixture()
    f.state.sheetProtectedRanges.set('data', [{ name: 'Old', sqref: 'A1', hasPassword: false }])
    await f.begin()
    value(
      await f.execute(
        run([
          {
            op: 'setAllowEditRanges',
            sheetId: 'data',
            ranges: [{ name: 'Inputs', range: 'B2:C9' }],
          },
        ]),
      ),
    )
    expect(f.state.sheetProtectedRanges.get('data')).toEqual([
      { name: 'Inputs', sqref: 'B2:C9', hasPassword: false },
    ])
    expect(f.state.editJournal.protectedRangesDirty.has('data')).toBe(true)
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(f.state.sheetProtectedRanges.get('data')).toEqual([
      { name: 'Old', sqref: 'A1', hasPassword: false },
    ])
    expect(f.state.editJournal.protectedRangesDirty.has('data')).toBe(false)
  })
})

describe('addImage from run attachments', () => {
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0])
  function imageFixture() {
    // the picture's natural size, as the browser measures it
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 960
        naturalHeight = 220
        onload: (() => void) | null = null
        set src(_: string) {
          queueMicrotask(() => this.onload?.())
        }
      },
    )
    const reads: { attachmentId: string; accept: string[] }[] = []
    const f = fixture(true, false, undefined, undefined, undefined, {
      readAttachment: async (request) => {
        reads.push(request)
        if (request.attachmentId === 'att-notes')
          return { ok: false, code: 'unsupported', message: 'not accepted' }
        return { ok: true, value: { name: 'Logo.png', bytes: png } }
      },
    })
    return { f, reads }
  }
  afterEach(() => vi.unstubAllGlobals())

  it('inserts an attached picture through the picture insert and undoes with the run', async () => {
    const { f, reads } = imageFixture()
    await f.begin('run', ['att-logo'])
    const result = value(
      await f.execute(
        run([{ op: 'addImage', sheetId: 'data', path: 'attachment:0', anchorCell: 'B2' }]),
      ),
    )
    expect(result.isError).not.toBe(true)
    expect(reads).toEqual([
      expect.objectContaining({ attachmentId: 'att-logo', accept: ['png', 'jpg', 'jpeg', 'gif'] }),
    ])
    const [visual] = f.state.editJournal.visualAdds
    expect(visual).toMatchObject({
      sheetId: 'data',
      kind: 'image',
      name: 'Logo.png',
      mediaType: 'image/png',
      // a 960 px wide picture fits a 480 px frame: 6 columns by 5 rows
      anchor: { fromRow: 1, fromColumn: 1, toRow: 6, toColumn: 7 },
    })
    expect(visual?.mediaDataUrl).toMatch(/^data:image\/png;base64,iVBORw0KGgo/)
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(f.state.editJournal.visualAdds).toEqual([])
  })

  it('refuses local paths, URLs and attachments that are not pictures', async () => {
    const { f } = imageFixture()
    await f.begin('run', ['att-notes'])
    for (const path of ['~/logo.png', 'https://example.com/a.png']) {
      const refused = value(
        await f.execute(run([{ op: 'addImage', sheetId: 'data', path, anchorCell: 'B2' }])),
      )
      expect(refused.isError).toBe(true)
      expect(refused.output).toContain('attachment:<index>')
    }
    const notPicture = value(
      await f.execute(
        run([{ op: 'addImage', sheetId: 'data', path: 'attachment:0', anchorCell: 'B2' }]),
      ),
    )
    expect(notPicture.isError).toBe(true)
    expect(notPicture.output).toContain('not a PNG, JPEG or GIF')
    const missing = value(
      await f.execute(
        run([{ op: 'addImage', sheetId: 'data', path: 'attachment:3', anchorCell: 'B2' }]),
      ),
    )
    expect(missing.output).toContain('no attachment 3')
    expect(f.state.editJournal.visualAdds).toEqual([])
  })
})

describe('applyCellStyle', () => {
  it('applies the gallery style as the ribbon does and undoes with the run', async () => {
    const f = fixture()
    const sheet = f.workbook.getSheetBySheetId('data')!
    await f.begin()
    const result = value(
      await f.execute(
        run([{ op: 'applyCellStyle', sheetId: 'data', range: 'B2:C3', style: 'output' }]),
      ),
    )
    expect(result.isError).not.toBe(true)
    const style = sheet.getRange('C3').getCellStyleData()
    expect(style?.bl).toBe(1)
    expect(style?.bg?.rgb).toBe('#F2F2F2')
    expect(journalCell(f, 'data', '2:2')?.style).toMatchObject({ bold: true, fillColor: '#F2F2F2' })
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(sheet.getRange('C3').getCellStyleData()?.bl).not.toBe(1)
  })

  it('refuses a style the gallery does not have', async () => {
    const f = fixture()
    await f.begin()
    const result = value(
      await f.execute(
        run([{ op: 'applyCellStyle', sheetId: 'data', range: 'B2', style: 'fancy' }]),
      ),
    )
    expect(result.isError).toBe(true)
    expect(result.output).toContain('style')
  })
})

describe('setTabColor', () => {
  it('colors the tab, records it for the save and undoes with the run', async () => {
    const f = fixture()
    const sheet = f.workbook.getSheetBySheetId('total')!
    await f.begin()
    const result = value(
      await f.execute(run([{ op: 'setTabColor', sheetId: 'total', color: '#FF0000' }])),
    )
    expect(result.isError).not.toBe(true)
    expect(sheet.getTabColor()).toBe('#FF0000')
    expect(toSavePageSetupStates(f.state.editJournal)).toEqual([
      { sheetId: 'total', tabColor: '#FF0000' },
    ])
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(sheet.getTabColor()).toBeFalsy()
    expect(toSavePageSetupStates(f.state.editJournal)).toEqual([])
  })
})

describe('setTheme', () => {
  function themedFixture() {
    const f = fixture()
    const file = f.state.file as unknown as {
      themeColors?: string[]
      themeFonts?: { major: string; minor: string }
      styles: unknown[]
    }
    file.themeColors = COLOR_SCHEMES[0]!.values.slice()
    file.themeFonts = { major: 'Calibri Light', minor: 'Calibri' }
    file.styles = []
    return { f, file }
  }

  it('applies a theme preset for the save and undoes with the run', async () => {
    const { f, file } = themedFixture()
    const ember = COLOR_SCHEMES.find((entry) => entry.id === 'ember')!
    await f.begin()
    const result = value(await f.execute(run([{ op: 'setTheme', theme: 'ember' }])))
    expect(result.isError).not.toBe(true)
    expect(f.state.editJournal.theme.colors).toEqual({ name: ember.name, values: ember.values })
    expect(f.state.editJournal.theme.fonts?.major).toBe('Trebuchet MS')
    expect(file.themeColors).toEqual(ember.values)
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(f.state.editJournal.theme).toEqual({})
    expect(file.themeColors).toEqual(COLOR_SCHEMES[0]!.values)
    expect(file.themeFonts).toEqual({ major: 'Calibri Light', minor: 'Calibri' })
  })

  it('names the available schemes for an unknown one, and needs a theme part', async () => {
    const { f, file } = themedFixture()
    await f.begin()
    const unknown = value(await f.execute(run([{ op: 'setTheme', colors: 'neon' }])))
    expect(unknown.isError).toBe(true)
    expect(unknown.output).toContain('unknown colors "neon"')
    expect(unknown.output).toContain('ember')
    delete file.themeColors
    const noTheme = value(await f.execute(run([{ op: 'setTheme', fonts: 'georgia' }])))
    expect(noTheme.isError).toBe(true)
    expect(noTheme.output).toContain('no theme part')
  })
})

describe('setCalculationMode, calculate and goalSeek', () => {
  /** The fixture's facade stub plus the formula facade the calculation commands use. */
  const calcFixture = () => {
    const f = fixture()
    const formula = f.runtime.univer.__getInjector().createInstance(FFormula)
    Object.assign(f.runtime.univerAPI, { getFormula: () => formula })
    return f
  }
  it('manual mode holds results until calculate, and undo returns to automatic', async () => {
    const f = calcFixture()
    const data = f.workbook.getSheetBySheetId('data')!
    const total = f.workbook.getSheetBySheetId('total')!
    await vi.waitFor(() => expect(total.getRange('A1').getValue()).toBe(4))
    await f.begin()
    value(await f.execute(run([{ op: 'setCalculationMode', mode: 'manual' }])))
    expect(isManualCalculation(f.runtime)).toBe(true)
    data.getRange('A1').setValue(5)
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(total.getRange('A1').getValue()).toBe(4)
    // an edit after the manual one needs a read first (agent-rpc.md, Places)
    const read = { id: 'read', name: 'read_range', input: { range: 'A1' } }
    value(await f.surface.execute({ runId: 'run', call: read }))
    value(await f.execute(run([{ op: 'calculate' }])))
    await vi.waitFor(() => expect(total.getRange('A1').getValue()).toBe(10))
    await f.end()
    // the manual edit is newer than the run: undo it first, then the run
    await f.runtime.univerAPI.undo()
    expect(await f.undo()).toBe('undone')
    expect(isManualCalculation(f.runtime)).toBe(false)
  })

  it('goalSeek solves the input cell through the dialog solver and undoes with the run', async () => {
    const f = calcFixture()
    const sheet = f.workbook.getSheetBySheetId('total')!
    sheet.getRange('B1:B2').setValues([[{ v: 1 }], [{ f: '=B1*2+1' }]])
    await vi.waitFor(() => expect(sheet.getRange('B2').getValue()).toBe(3))
    await f.begin()
    const result = value(
      await f.execute(
        run([{ op: 'goalSeek', sheetId: 'total', setCell: 'B2', toValue: 11, byCell: 'B1' }]),
      ),
    )
    expect(result.isError).not.toBe(true)
    expect(result.output).toContain('goalSeek: B2 = 11')
    expect(sheet.getRange('B1').getValue()).toBeCloseTo(5)
    expect(journalCell(f, 'total', '0:1')?.value).toBeCloseTo(5)
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(sheet.getRange('B1').getValue()).toBe(1)
  })

  it('goalSeek needs a formula in setCell', async () => {
    const f = fixture()
    await f.begin()
    const result = value(
      await f.execute(
        run([{ op: 'goalSeek', sheetId: 'data', setCell: 'C1', toValue: 1, byCell: 'D1' }]),
      ),
    )
    expect(result.isError).toBe(true)
    expect(result.output).toContain('C1 must hold a formula')
  })
})

describe('autofitColWidth and autofitRowHeight', () => {
  it("autofitColWidth sends the ribbon's column autofit over whole columns of the op's sheet", async () => {
    const f = fixture()
    // the measuring command lives in Univer's UI plugin (it lays out the text in the
    // browser); record what the op sends it, as the ribbon test does
    const sent: unknown[] = []
    f.runtime.univer
      .__getInjector()
      .get(ICommandService)
      .registerCommand({
        id: 'sheet.command.set-col-auto-width',
        type: CommandType.COMMAND,
        handler: (_, params) => {
          sent.push(params)
          return true
        },
      })
    await f.begin()
    const result = value(
      await f.execute(run([{ op: 'autofitColWidth', sheetId: 'total', column: 'B', count: 2 }])),
    )
    expect(result.isError).not.toBe(true)
    expect(sent).toEqual([
      {
        unitId: 'wb',
        subUnitId: 'total',
        ranges: [{ startRow: 0, endRow: 39, startColumn: 1, endColumn: 2 }],
      },
    ])
    // the command reads the shown sheet's layout, so the op's sheet is shown first
    expect(f.workbook.getActiveSheet().getSheetId()).toBe('total')
  })

  it('autofitRowHeight turns whole rows back to automatic height and undoes with the run', async () => {
    const f = fixture()
    const sheet = f.workbook.getSheetBySheetId('data')!
    const rows = sheet.getSheet().getRowManager()
    const auto = () => [1, 2, 3].map((row) => rows.getRow(row)?.ia ?? null)
    sheet.setRowHeightsForced(1, 3, 60)
    expect(auto()).toEqual([0, 0, 0])
    await f.begin()
    const result = value(
      await f.execute(run([{ op: 'autofitRowHeight', sheetId: 'data', row: 3, count: 2 }])),
    )
    expect(result.isError).not.toBe(true)
    expect(auto()).toEqual([0, 1, 1])
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(auto()).toEqual([0, 0, 0])
  })
})

describe('editPivot', () => {
  const PIVOT = 'xl/pivotTables/pivotTable1.xml'
  const CACHE = 'xl/pivotCache/pivotCacheDefinition1.xml'
  /** Data!A1:C5 (Region, Rep, Sales) with a file pivot of sum Sales by Region at Total!D1:E4. */
  function pivotFixture(definition: Partial<PivotDefinition> = {}) {
    const f = fixture()
    const data = f.workbook.getSheetBySheetId('data')!
    data.getRange('A1:C5').setValues([
      [{ v: 'Region' }, { v: 'Rep' }, { v: 'Sales' }],
      [{ v: 'East' }, { v: 'Ann' }, { v: 1 }],
      [{ v: 'East' }, { v: 'Bob' }, { v: 2 }],
      [{ v: 'West' }, { v: 'Ann' }, { v: 4 }],
      [{ v: 'West' }, { v: 'Cy' }, { v: 8 }],
    ])
    const total = f.workbook.getSheetBySheetId('total')!
    total.getRange('D1:E4').setValues([
      [{ v: 'Region' }, { v: 'Sum of Sales' }],
      [{ v: 'East' }, { v: 3 }],
      [{ v: 'West' }, { v: 12 }],
      [{ v: 'Grand Total' }, { v: 15 }],
    ])
    const meta = f.state.file.sheets.find((sheet) => sheet.id === 'total')!
    const pivotTables = meta.pivotTables as { path: string; cachePath: string; outputRef: string }[]
    pivotTables.push({ path: PIVOT, cachePath: CACHE, outputRef: 'D1:E4' })
    ;(meta.pivotRanges as unknown[]).push({ startRow: 0, endRow: 3, startColumn: 3, endColumn: 4 })
    f.state.pivotDefinitions.set(PIVOT, {
      outputRef: 'D1:E4',
      firstDataRow: 1,
      firstDataCol: 1,
      fields: [
        { name: 'Region', sharedItems: [] },
        { name: 'Rep', sharedItems: [] },
        { name: 'Sales', sharedItems: [] },
      ],
      fieldItems: [[], [], []],
      rowFields: [0],
      colFields: [],
      rowLines: [],
      colLines: [],
      dataFields: [{ name: 'Sum of Sales', field: 2, subtotal: 'sum' }],
      pageFields: [],
      filters: [],
      sourceSheet: 'Data',
      sourceRef: 'A1:C5',
      unsupported: [],
      ...definition,
    } as PivotDefinition)
    return { f, total, meta: pivotTables[0]! }
  }

  it('relays the pivot out through the Edit PivotTable path and undoes with the run', async () => {
    const { f, total, meta } = pivotFixture()
    await f.begin()
    const result = value(
      await f.execute(
        run([
          {
            op: 'editPivot',
            sheetId: 'total',
            cell: 'E2',
            rowFields: ['Rep'],
            values: [{ field: 'Sales', agg: 'max' }],
          },
        ]),
      ),
    )
    expect(result.isError).not.toBe(true)
    expect(total.getRange('D2').getValue()).toBe('Ann')
    expect(total.getRange('E2').getValue()).toBe(4)
    expect(total.getRange('D5').getValue()).toBe('Grand Total')
    expect(f.state.editJournal.pivotCacheRefresh.has(CACHE)).toBe(true)
    expect(f.state.editJournal.pivotRefreshUpdates.get(PIVOT)).toMatchObject({
      sheetId: 'total',
      newOutputRef: 'D1:E5',
    })
    expect(meta.outputRef).toBe('D1:E5')
    await f.end()
    expect(await f.undo()).toBe('undone')
    expect(total.getRange('D2').getValue()).toBe('East')
    expect(total.getRange('D5').getValue()).toBeFalsy()
    expect(f.state.editJournal.pivotCacheRefresh.has(CACHE)).toBe(false)
    expect(f.state.editJournal.pivotRefreshUpdates.has(PIVOT)).toBe(false)
    expect(f.state.pivotDefinitions.has(PIVOT)).toBe(true)
    expect(meta.outputRef).toBe('D1:E4')
  })

  it('refuses a cell outside any pivot and a pivot with report filters', async () => {
    const { f } = pivotFixture({ pageFields: [{ field: 1, item: null }] })
    await f.begin()
    const outside = value(
      await f.execute(
        run([
          {
            op: 'editPivot',
            sheetId: 'total',
            cell: 'H9',
            rowFields: ['Rep'],
            values: [{ field: 'Sales', agg: 'sum' }],
          },
        ]),
      ),
    )
    expect(outside.output).toContain('H9 is not inside a pivot table')
    const filtered = value(
      await f.execute(
        run([
          {
            op: 'editPivot',
            sheetId: 'total',
            cell: 'D1',
            rowFields: ['Rep'],
            values: [{ field: 'Sales', agg: 'sum' }],
          },
        ]),
      ),
    )
    expect(filtered.isError).toBe(true)
    expect(filtered.output).toContain('report filters')
  })
})
