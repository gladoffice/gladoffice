// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { parityWorkbook } from './parity-workbook'

const books: ReturnType<typeof parityWorkbook>[] = []
function boot() {
  const book = parityWorkbook(
    {
      0: {
        0: { f: '=2+3', s: { fs: 11, cl: { rgb: '#445566' } } },
        1: { v: 'outside', s: { it: 1 } },
      },
      1: { 0: { v: 9 } },
    },
    true,
  )
  book.select('A1:A2')
  books.push(book)
  return book
}
afterEach(() => {
  for (const book of books.splice(0)) book.dispose()
})

function savedStyle(saved: Awaited<ReturnType<ReturnType<typeof boot>['save']>>, address: string) {
  const sheet = new DOMParser().parseFromString(saved.sheetXml, 'application/xml')
  const styles = new DOMParser().parseFromString(saved.stylesXml, 'application/xml')
  const xf =
    styles.querySelector('cellXfs')!.children[
      Number(sheet.querySelector(`c[r="${address}"]`)!.getAttribute('s'))
    ]!
  return {
    font: styles.querySelector('fonts')!.children[Number(xf.getAttribute('fontId'))]!,
    border: styles.querySelector('borders')!.children[Number(xf.getAttribute('borderId'))]!,
  }
}

async function historyPreservesFormula(book: ReturnType<typeof boot>, before: unknown) {
  expect(book.sheet.getRange('A1').getFormula()).toBe('=2+3')
  await book.univerAPI.undo()
  expect(book.sheet.getRange('A1').getCellStyleData()).toEqual(before)
  expect(book.sheet.getRange('A1').getFormula()).toBe('=2+3')
  await book.univerAPI.redo()
  expect(book.sheet.getRange('A1').getFormula()).toBe('=2+3')
  await vi.waitFor(() => expect(book.sheet.getRange('A1').getValue()).toBe(5))
  const saved = await book.save()
  expect(saved.cells.A1?.formula).toBe('=2+3')
  expect(saved.cells.A2?.value).toBe(9)
  expect(saved.cells.B1?.value).toBe('outside')
  expect(savedStyle(saved, 'B1').font.querySelector('i')).not.toBeNull()
  return saved
}

describe('Font size action workbook parity', () => {
  it.each([1, 11.5, 409])(
    'persists %s points and preserves formulas through history',
    async (size) => {
      const book = boot()
      await vi.waitFor(() => expect(book.sheet.getRange('A1').getValue()).toBe(5))
      const before = book.sheet.getRange('A1').getCellStyleData()
      handleRibbonCommand(book.ribbon, `font-size:${size}`)
      expect(book.sheet.getRange('A1').getFontSize()).toBe(size)
      expect(book.sheet.getRange('A2').getFontSize()).toBe(size)
      const saved = await historyPreservesFormula(book, before)
      for (const address of ['A1', 'A2'])
        expect(savedStyle(saved, address).font.querySelector('sz')?.getAttribute('val')).toBe(
          String(size),
        )
    },
  )
})

describe('Font color action workbook parity', () => {
  it.each(['#00AA44', '#ABCDEF', 'auto'])(
    'persists %s and preserves formulas through history',
    async (color) => {
      const book = boot()
      await vi.waitFor(() => expect(book.sheet.getRange('A1').getValue()).toBe(5))
      const before = book.sheet.getRange('A1').getCellStyleData()
      handleRibbonCommand(book.ribbon, `font-color:${color}`)
      expect(book.sheet.getRange('A1').getCellStyleData()?.cl?.rgb ?? null).toBe(
        color === 'auto' ? null : color,
      )
      const saved = await historyPreservesFormula(book, before)
      for (const address of ['A1', 'A2'])
        expect(
          savedStyle(saved, address).font.querySelector('color')?.getAttribute('rgb') ?? null,
        ).toBe(color === 'auto' ? null : `FF${color.slice(1)}`)
    },
  )
})

describe('Border color action workbook parity', () => {
  it.each([
    ['outer', '#ABCDEF', 'thin'],
    ['bottom', '#00AA44', 'thin'],
    ['all', '#12AB34', 'double'],
  ])(
    'persists %s edges with %s and %s lines without replacing formulas',
    async (border, color, line) => {
      const book = boot()
      await vi.waitFor(() => expect(book.sheet.getRange('A1').getValue()).toBe(5))
      const before = book.sheet.getRange('A1').getCellStyleData()
      handleRibbonCommand(book.ribbon, `border:${border}:${color}:${line}`)
      const saved = await historyPreservesFormula(book, before)
      const bottom = savedStyle(saved, 'A2').border.querySelector('bottom')!
      expect(bottom.getAttribute('style')).toBe(line)
      expect(bottom.querySelector('color')?.getAttribute('rgb')).toBe(`FF${color!.slice(1)}`)
      if (border !== 'bottom') {
        const top = savedStyle(saved, 'A1').border.querySelector('top')!
        expect(top.getAttribute('style')).toBe(line)
        expect(top.querySelector('color')?.getAttribute('rgb')).toBe(`FF${color!.slice(1)}`)
      }
    },
  )
})
