// SPDX-License-Identifier: Apache-2.0
// Style commands that patch raw style keys (double underline, justify and distributed
// alignment, indent) change only the style: the cells keep their formulas and values,
// in the grid and in the saved file, and one Undo takes the style back.
import { afterEach, describe, expect, it } from 'vitest'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { parityWorkbook } from './parity-workbook'

const books: ReturnType<typeof parityWorkbook>[] = []
afterEach(() => {
  books.splice(0).forEach((book) => book.dispose())
})

/** A1 = '=5/4' (a formula), A2 = 7 (a value), both selected. */
function boot() {
  const book = parityWorkbook({ 0: { 0: { f: '=5/4' } }, 1: { 0: { v: 7 } } }, true)
  books.push(book)
  book.select('A1:A2')
  return book
}

describe('raw style patches keep the cells', () => {
  it.each([
    ['underline:double', 'ul', { s: 1, t: 10 }],
    ['align:justify', 'ht', 4],
    ['align:distributed', 'ht', 6],
    ['valign:distributed', 'vt', 4],
    ['indent:2', 'pd', { l: expect.any(Number) }],
  ] as const)(
    '%s styles the selection and keeps formulas and values',
    async (command, key, value) => {
      const b = boot()
      handleRibbonCommand(b.ribbon, command)
      expect(b.sheet.getRange('A1').getFormula()).toBe('=5/4')
      expect(b.sheet.getRange('A2').getValue()).toBe(7)
      for (const address of ['A1', 'A2'])
        expect(b.sheet.getRange(address).getCellStyleData()?.[key]).toEqual(value)
      const saved = await b.save()
      expect(saved.cells.A1?.formula).toBe('=5/4')
      expect(saved.cells.A2?.value).toBe(7)
      await b.univerAPI.undo()
      expect(b.sheet.getRange('A1').getFormula()).toBe('=5/4')
      for (const address of ['A1', 'A2'])
        expect(b.sheet.getRange(address).getCellStyleData()?.[key] ?? null).toBeNull()
    },
  )
})

describe('font lines toggle independently', () => {
  it.each([
    ['underline', 'strike', 'ul', 'st'],
    ['strike', 'underline', 'st', 'ul'],
  ] as const)('turning %s off keeps %s', (off, kept, offKey, keptKey) => {
    const b = boot()
    handleRibbonCommand(b.ribbon, off)
    handleRibbonCommand(b.ribbon, kept)
    handleRibbonCommand(b.ribbon, off)
    for (const address of ['A1', 'A2']) {
      const style = b.sheet.getRange(address).getCellStyleData()
      expect(style?.[offKey]?.s ?? 0).toBe(0)
      expect(style?.[keptKey]?.s).toBe(1)
    }
  })
})
