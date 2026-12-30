// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { placeOf } from '../src/renderer/app/change-place'
import type { UniverRuntime } from '../src/renderer/univer-state'
import { parityWorkbook } from './parity-workbook'

const runtime = {
  univerAPI: {
    getActiveWorkbook: () => ({ getSheetBySheetId: () => ({ getSheetName: () => 'Data' }) }),
  },
} as unknown as UniverRuntime
const written = (cellValue: object) =>
  placeOf(runtime, {
    id: 'sheet.mutation.set-range-values',
    params: { subUnitId: 'data', cellValue },
  })

it('a paste is named with the words of its cells, and how many the model is not shown', () => {
  expect(written({ 4: { 0: { v: 'typed' } } })).toBe('set-range-values Data A5 typed')
  expect(written({ 1: { 0: { v: 'West' }, 1: { f: '=A1*2', v: 4 } }, 2: { 0: { v: 0 } } })).toBe(
    'set-range-values Data A2:B3 A2: West, B2: =A1*2, A3: 0',
  )
  const rows = Object.fromEntries(
    Array.from({ length: 500 }, (_, row) => [row, { 0: { v: `Item ${row}` }, 1: { v: null } }]),
  )
  const said = written(rows)
  const shown = said.match(/Item \d+/g)!.length
  expect(said).toContain('A1: Item 0, A2: Item 1')
  // the emptied cells of column B too
  expect(said).toMatch(new RegExp(`\\(${1000 - shown} more cells not shown\\)$`))
  expect(said.length).toBeLessThan(300)
  expect(written({ 0: { 0: { v: 'x'.repeat(100) } } })).toContain(
    '… (20 more characters not shown)',
  )
})

it('a filled cell is named with its shifted formula', ({ onTestFinished }) => {
  const cellValue = { 1: { 1: { si: 'fill', v: 6 } } }
  const book = parityWorkbook({ 0: { 1: { si: 'fill', f: '=A1*2' } }, ...cellValue }, true)
  onTestFinished(book.dispose)
  const change = {
    id: 'sheet.mutation.set-range-values',
    params: { cellValue, subUnitId: book.sheet.getSheetId() },
  }
  expect(placeOf(book.runtime, change)).toContain('B2 =A2*2')
})

it('cells with rich text and emptied ones are counted, a change of their format is not', () => {
  const rich = { v: null, p: { body: { dataStream: 'Rich words\r\n' } } }
  expect(written({ 1: { 0: rich, 1: { v: 'West' } }, 2: { 0: null, 1: { v: null } } })).toBe(
    'set-range-values Data A2:B3 B2: West (3 more cells not shown)',
  )
  expect(written({ 1: { 0: rich } })).toBe('set-range-values Data A2 (1 more cells not shown)')
  expect(written({ 1: { 0: { s: 'bold' }, 1: { s: 'bold' } } })).toBe('set-range-values Data A2:B2')
})
