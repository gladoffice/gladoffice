// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { solveGoalSeek } from '../src/renderer/goal-seek'
import { beginUndoBatch } from '../src/renderer/undo-batch'
import { setManualCalculation } from '../src/renderer/calc-options'
import { handleCreateSubtotal, handleOutline } from '../src/renderer/data-tools-actions'
import { sheetOutline } from '../src/renderer/univer-sync'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { parityWorkbook } from './parity-workbook'

const books: ReturnType<typeof parityWorkbook>[] = []
function boot(...args: Parameters<typeof parityWorkbook>) {
  const book = parityWorkbook(...args)
  books.push(book)
  return book
}
afterEach(() => {
  for (const book of books.splice(0)) book.dispose()
})

describe('Goal Seek workbook parity', () => {
  it.each([false, true])(
    'solves a formula, persists and undoes once in manual mode %s',
    async (manual) => {
      const b = boot({ 0: { 0: { v: 2 }, 1: { f: '=A1*3+2' }, 2: { v: 'keep' } } }, true)
      await vi.waitFor(() => expect(b.sheet.getRange('B1').getValue()).toBe(8))
      setManualCalculation(b.runtime, manual)
      const result = await solveGoalSeek(b.runtime, { setCell: 'B1', byCell: 'A1', toValue: 32 })
      expect(result.found).toBe(true)
      expect(result.solution).toBeCloseTo(10)
      expect(b.sheet.getRange('B1').getValue()).toBeCloseTo(32)
      const saved = await b.save()
      expect(saved.cells.A1?.value).toBeCloseTo(10)
      expect(saved.cells.B1?.formula).toBe('=A1*3+2')
      expect(saved.cells.C1?.value).toBe('keep')
      expect(saved.marker).toContain('must-survive')
      await b.univerAPI.undo()
      expect(b.sheet.getRange('A1').getValue()).toBe(2)
      expect((await b.save()).cells.A1?.value).toBe(2)
      await b.univerAPI.redo()
      expect(b.sheet.getRange('A1').getValue()).toBeCloseTo(10)
    },
    15_000,
  )

  it('leaves the undo batch free while it awaits recalculation', async () => {
    const b = boot({ 0: { 0: { v: 2 }, 1: { f: '=A1*3+2' } } }, true)
    await vi.waitFor(() => expect(b.sheet.getRange('B1').getValue()).toBe(8))
    const solving = solveGoalSeek(b.runtime, { setCell: 'B1', byCell: 'A1', toValue: 32 })
    // An AI apply may start in the dock while the solver waits for a recalc.
    expect(() => beginUndoBatch(b.runtime).settle()).not.toThrow()
    expect((await solving).found).toBe(true)
    await b.univerAPI.undo()
    expect(b.sheet.getRange('A1').getValue()).toBe(2)
  }, 15_000)

  it('restores the original number when the target cannot converge', async () => {
    const b = boot({ 0: { 0: { v: 4 }, 1: { f: '=A1*0+7' } } }, true)
    await vi.waitFor(() => expect(b.sheet.getRange('B1').getValue()).toBe(7))
    expect(
      (await solveGoalSeek(b.runtime, { setCell: 'B1', byCell: 'A1', toValue: 10 })).found,
    ).toBe(false)
    expect(b.sheet.getRange('A1').getValue()).toBe(4)
    expect((await b.save()).cells.A1?.value).toBe(4)
  }, 15_000)

  it('restores an empty changing cell after a formula error', async () => {
    const b = boot({ 0: { 1: { f: '=1/A1' } } }, true)
    await vi.waitFor(() => expect(b.sheet.getRange('B1').getValue()).toBe('#DIV/0!'))
    await expect(
      solveGoalSeek(b.runtime, { setCell: 'B1', byCell: 'A1', toValue: 10 }),
    ).rejects.toThrow()
    expect(b.sheet.getRange('A1').getValue()).toBeNull()
  }, 15_000)

  it.each([{ v: 'text' }, { f: '=2' }])(
    'rejects an unsafe changing cell %j without editing it',
    async (cell) => {
      const b = boot({ 0: { 0: cell, 1: { f: '=A1+1' } } }, true)
      const before = b.sheet.getRange('A1').getCellData()
      await expect(
        solveGoalSeek(b.runtime, { setCell: 'B1', byCell: 'A1', toValue: 10 }),
      ).rejects.toThrow()
      expect(b.sheet.getRange('A1').getCellData()).toEqual(before)
    },
  )

  it('rejects a target without a formula without changing cells', async () => {
    const b = boot({ 0: { 0: { v: 2 }, 1: { v: 8 } } }, true)
    await expect(
      solveGoalSeek(b.runtime, { setCell: 'B1', byCell: 'A1', toValue: 10 }),
    ).rejects.toThrow()
    expect(b.sheet.getRange('A1:B1').getValues()).toEqual([[2, 8]])
  })
})

describe('Subtotal workbook parity', () => {
  it.each([
    ['sum', 9],
    ['count', 3],
    ['average', 1],
  ] as const)('inserts and persists %s subtotal formulas and undoes once', async (agg, fn) => {
    const b = boot(
      {
        0: { 0: { v: 'Group' }, 1: { v: 'Value' } },
        1: { 0: { v: 'A' }, 1: { v: 2 } },
        2: { 0: { v: 'A' }, 1: { v: 4 } },
        3: { 0: { v: 'B' }, 1: { v: 8 } },
        4: { 0: { v: 'A' }, 1: { v: 3 } },
      },
      true,
    )
    b.select('A1:B5')
    const before = b.sheet.getRange('A1:B9').getValues()
    expect(handleCreateSubtotal(b.data, { groupCol: 0, valueCol: 1, agg })).toBeNull()
    expect(b.sheet.getRange('A1:A9').getValues().flat()).toEqual([
      'Group',
      'A',
      'A',
      'A Total',
      'B',
      'B Total',
      'A',
      'A Total',
      'Grand Total',
    ])
    const total = agg === 'sum' ? 17 : agg === 'count' ? 4 : 4.25
    await vi.waitFor(() => expect(b.sheet.getRange('B9').getValue()).toBe(total))
    const saved = await b.save()
    expect(saved.cells.B4?.formula).toBe(`=SUBTOTAL(${fn},$B$2:$B$3)`)
    expect(saved.cells.B6?.formula).toBe(`=SUBTOTAL(${fn},$B$5)`)
    expect(saved.cells.B8?.formula).toBe(`=SUBTOTAL(${fn},$B$7)`)
    expect(saved.cells.B9?.formula).toBe(`=SUBTOTAL(${fn},$B$2:$B$8)`)
    expect(saved.cells.B5?.value).toBe(8)
    expect(saved.cells.B7?.value).toBe(3)
    await b.univerAPI.undo()
    expect(b.sheet.getRange('A1:B9').getValues()).toEqual(before)
    expect(await b.univerAPI.redo()).toBe(true)
    expect(b.sheet.getRange('B9').getFormula()).toBe(`=SUBTOTAL(${fn},$B$2:$B$8)`)
    await vi.waitFor(() => expect(b.sheet.getRange('B9').getValue()).toBe(total))
    expect(b.sheet.getRange('A9').getValue()).toBe('Grand Total')
  })

  it('rejects a header-only selection and identical columns without edits', () => {
    const b = boot({ 0: { 0: { v: 'Header' } }, 1: { 0: { v: 'Value' } } })
    b.select('A1')
    expect(handleCreateSubtotal(b.data, { groupCol: 0, valueCol: 1, agg: 'sum' })).toBeTypeOf(
      'string',
    )
    b.select('A1:A2')
    expect(handleCreateSubtotal(b.data, { groupCol: 0, valueCol: 0, agg: 'sum' })).toBeTypeOf(
      'string',
    )
    expect(b.sheet.getRange('A1:A3').getValues()).toEqual([['Header'], ['Value'], [null]])
  })
})

describe('Outline workbook parity', () => {
  it.each(['rows', 'cols'] as const)(
    'groups and ungroups %s with persisted undo and redo',
    async (axis) => {
      const b = boot()
      b.select('B2:C3')
      const entries = sheetOutline(b.state, 'sheet-1')[axis]
      handleOutline(b.data, 'group', axis)
      expect([...entries]).toEqual([
        [1, { level: 1, collapsed: false }],
        [2, { level: 1, collapsed: false }],
      ])
      expect((await b.save()).sheetXml).toContain('outlineLevel="1"')
      await b.univerAPI.undo()
      expect([...entries]).toEqual([])
      expect((await b.save()).sheetXml).not.toContain('outlineLevel=')
      await b.univerAPI.redo()
      expect(entries.get(1)?.level).toBe(1)
      handleOutline(b.data, 'ungroup', axis)
      expect(entries.get(1)?.level).toBe(0)
      expect((await b.save()).sheetXml).not.toContain('outlineLevel=')
      await b.univerAPI.undo()
      expect(entries.get(1)?.level).toBe(1)
    },
  )

  it.each(['rows', 'cols'] as const)(
    'clamps %s levels and preserves mixed runs and collapsed flags',
    (axis) => {
      const b = boot()
      b.select('B2:D4')
      const entries = sheetOutline(b.state, 'sheet-1')[axis]
      entries.set(1, { level: 7, collapsed: true })
      entries.set(2, { level: 0, collapsed: false })
      entries.set(3, { level: 2, collapsed: false })
      handleOutline(b.data, 'group', axis)
      expect([...entries.values()]).toEqual([
        { level: 7, collapsed: true },
        { level: 1, collapsed: false },
        { level: 3, collapsed: false },
      ])
      for (let n = 0; n < 8; n++) handleOutline(b.data, 'ungroup', axis)
      expect([...entries.values()].map((entry) => entry.level)).toEqual([0, 0, 0])
    },
  )

  it.each(['rows', 'cols'] as const)(
    'outline-hide-detail and outline-show-detail on %s run from the ribbon with summary metadata in the same undo step',
    async (axis) => {
      const b = boot()
      b.select('B2:C3')
      const entries = sheetOutline(b.state, 'sheet-1')[axis]
      handleRibbonCommand(b.ribbon, `outline-hide-detail:${axis}`)
      expect(entries.get(3)?.collapsed).toBe(true)
      const saved = await b.save()
      expect(saved.sheetXml).toContain('hidden="1"')
      expect(saved.sheetXml).toContain('collapsed="1"')
      await b.univerAPI.undo()
      expect(entries.has(3)).toBe(false)
      expect((await b.save()).sheetXml).not.toMatch(/(?:hidden|collapsed)="1"/)
      await b.univerAPI.redo()
      expect(entries.get(3)?.collapsed).toBe(true)
      b.select('B2:C3')
      handleRibbonCommand(b.ribbon, `outline-show-detail:${axis}`)
      expect((await b.save()).sheetXml).not.toMatch(/(?:hidden|collapsed)="1"/)
      await b.univerAPI.undo()
      expect((await b.save()).sheetXml).toContain('collapsed="1"')
    },
  )
})
