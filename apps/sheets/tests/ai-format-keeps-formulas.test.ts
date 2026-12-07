// SPDX-License-Identifier: Apache-2.0
// The assistant's format ops and set_hyperlink change only the style: formula cells keep
// their formulas, in the grid and in the saved file (as the ribbon's style commands do).
import { afterEach, describe, expect, it } from 'vitest'
import type { CellFormatPatch } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { applyAiHyperlink, applyFormatPatchToRange } from '../src/renderer/univer-sync'
import type { LazyWorkbookState } from '../src/renderer/univer-state'
import { parityWorkbook } from './parity-workbook'

const books: ReturnType<typeof parityWorkbook>[] = []
afterEach(() => {
  books.splice(0).forEach((book) => book.dispose())
})

const styled = { ff: 'Arial', fs: 14, ht: 2, vt: 1, tb: 3, cl: { rgb: '#FF0000' } }

/** A1 = '=5/4' (a formula), A2 = 7 (a value), both styled. */
function boot() {
  const book = parityWorkbook(
    { 0: { 0: { f: '=5/4', s: styled } }, 1: { 0: { v: 7, s: styled } } },
    true,
  )
  books.push(book)
  return book
}

async function expectCellsKept(book: ReturnType<typeof boot>) {
  expect(book.sheet.getRange('A1').getFormula()).toBe('=5/4')
  expect(book.sheet.getRange('A2').getValue()).toBe(7)
  const saved = await book.save()
  expect(saved.cells.A1?.formula).toBe('=5/4')
  expect(saved.cells.A2?.value).toBe(7)
}

describe('assistant format ops keep formulas', () => {
  it.each([
    [{ strikethrough: true }, 'st', { s: 1 }],
    [{ textRotation: 45 }, 'tr', { a: 45 }],
    [{ textRotation: 'vertical' }, 'tr', { v: 1 }],
    [{ fontFamily: null }, 'ff', null],
    [{ fontSize: null }, 'fs', null],
    [{ horizontalAlign: null }, 'ht', null],
    [{ verticalAlign: null }, 'vt', null],
    [{ wrapText: null }, 'tb', null],
    [{ indent: 2 }, 'pd', { l: expect.any(Number) }],
  ] as [CellFormatPatch, string, unknown][])(
    '%o styles the range and keeps formulas and values',
    async (patch, key, value) => {
      const book = boot()
      applyFormatPatchToRange(book.sheet.getRange('A1:A2'), patch)
      for (const address of ['A1', 'A2']) {
        const style = book.sheet.getRange(address).getCellStyleData() as Record<string, unknown>
        if (value === null) expect(style?.[key] ?? null).toBeNull()
        else expect(style?.[key]).toMatchObject(value as object)
      }
      await expectCellsKept(book)
    },
  )
})

describe('set_hyperlink keeps the formula', () => {
  it.each([['https://example.com/'], [null]])('target %s', async (target) => {
    const book = boot()
    const state = { ...book.state, hyperlinkTargets: new Map() } as LazyWorkbookState
    for (const address of ['A1', 'A2'])
      applyAiHyperlink(state, book.sheet, {
        op: 'set_hyperlink',
        sheetId: book.sheet.getSheetId(),
        address,
        target,
      })
    for (const address of ['A1', 'A2']) {
      const style = book.sheet.getRange(address).getCellStyleData()
      expect(style?.ul?.s ?? null).toBe(target ? 1 : null)
      expect(style?.cl?.rgb ?? null).toBe(target ? '#0563C1' : null)
    }
    expect(book.sheet.getRange('A1').getFormula()).toBe('=5/4')
    expect(book.sheet.getRange('A2').getValue()).toBe(7)
  })
})
