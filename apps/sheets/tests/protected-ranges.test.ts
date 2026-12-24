// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'

import {
  createEditJournal,
  recordStructuralOp,
  type StructuralJournalOp,
} from '../src/renderer/edit-journal'
import {
  mapFilterRange,
  mapProtectedRanges,
  validationsNow,
} from '../src/renderer/moved-file-state'
import type { LazyWorkbookState } from '../src/renderer/univer-state'

const range = (name: string, sqref: string) => ({ name, sqref, hasPassword: false })

describe('mapProtectedRanges', () => {
  it('shifts areas through row inserts and column removals', () => {
    const mapped = mapProtectedRanges(
      [range('Data', 'B3:D6'), range('Cell', 'B2')],
      [
        { kind: 'insert-rows', index: 1, count: 2 },
        { kind: 'remove-cols', index: 0, count: 1 },
      ],
    )
    expect(mapped).toEqual([range('Data', 'A5:C8'), range('Cell', 'A4')])
  })

  it('shrinks partially deleted areas and drops fully deleted ones', () => {
    const mapped = mapProtectedRanges(
      [range('Shrinks', 'A2:A5'), range('Gone', 'A3:A4'), range('Multi', 'A1 A3:A4')],
      [{ kind: 'remove-rows', index: 2, count: 2 }],
    )
    expect(mapped).toEqual([range('Shrinks', 'A2:A3'), range('Multi', 'A1')])
  })

  it('splits a partially moved range into exact runs instead of the envelope', () => {
    // Rows 2-3 (file) move to the tail: file rows 1,2,3 land on screen 4,5,1.
    const mapped = mapProtectedRanges(
      [range('Data', 'A2:A4')],
      [{ kind: 'move-rows', index: 1, count: 2, before: 6 }],
    )
    expect(mapped).toEqual([range('Data', 'A2 A5:A6')])
  })

  it('returns the input unchanged without ops and keeps unparseable parts', () => {
    const untouched = [range('Data', 'B3:D6')]
    expect(mapProtectedRanges(untouched, [])).toEqual(untouched)
    expect(
      mapProtectedRanges([range('Odd', 'NotARef')], [{ kind: 'insert-rows', index: 0, count: 1 }]),
    ).toEqual([range('Odd', 'NotARef')])
  })
})

it('the place of a filter moves, and stays known when its cells are deleted', () => {
  const origin = {
    origin: 'worksheet',
    range: { startRow: 2, endRow: 6, startColumn: 1, endColumn: 3 },
  }
  const moved = mapFilterRange(origin, { kind: 'insert-rows', index: 0, count: 2 })
  expect(moved.range).toEqual({ ...origin.range, startRow: 4, endRow: 8 })
  expect(mapFilterRange(origin, { kind: 'remove-rows', index: 2, count: 5 })).toBe(origin)
})

it('rules read after rows moved stand where the save will have them', () => {
  const editJournal = createEditJournal()
  const record = (id: string, op: StructuralJournalOp) => recordStructuralOp(editJournal, id, op)
  record('a', { kind: 'insert-rows', index: 0, count: 1 })
  record('a', { kind: 'remove-rows', index: 2, count: 1 })
  record('b', { kind: 'insert-cols', index: 0, count: 1 })
  const file = {
    sheets: [
      { id: 'a', name: 'Data' },
      { id: 'b', name: 'Other' },
    ],
  }
  const area = { startRow: 1, endRow: 4, startColumn: 0, endColumn: 0 }
  const rule = { ranges: [area], formulas: ['$A2>Other!$B$1'], priority: 3 }
  const state = { file, editJournal } as unknown as LazyWorkbookState
  expect(validationsNow(state, 'a', [rule])).toEqual([
    { ranges: [{ ...area, startRow: 2 }], formulas: ['$A3>Other!$C$1'], priority: 3 },
  ])
})
