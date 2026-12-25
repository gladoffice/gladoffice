// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { placeOf } from '../src/renderer/app/change-place'
import type { UniverRuntime } from '../src/renderer/univer-state'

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
  expect(said).toMatch(new RegExp(`\\(${500 - shown} more cells not shown\\)$`))
  expect(said.length).toBeLessThan(300)
  expect(written({ 0: { 0: { v: 'x'.repeat(100) } } })).toContain(
    '… (20 more characters not shown)',
  )
})
