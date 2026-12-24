// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Headless editor ops.
import { describe, expect, it } from 'vitest'
import {
  outlineLevelRuns,
  splitFields,
  subtotalFormula,
  subtotalGroups,
  subtotalRows,
} from '../src/outline-subtotal'

describe('outline, subtotal and text to columns rules', () => {
  it('group and ungroup move each run of equal levels by one within 0-7', () => {
    const levels = new Map([
      [3, 1],
      [4, 1],
      [6, 7],
    ])
    const at = (index: number) => levels.get(index) ?? 0
    expect(outlineLevelRuns(at, 2, 6, 'group')).toEqual([
      { start: 2, end: 2, level: 1 },
      { start: 3, end: 4, level: 2 },
      { start: 5, end: 5, level: 1 },
    ])
    expect(outlineLevelRuns(at, 2, 4, 'ungroup')).toEqual([{ start: 3, end: 4, level: 0 }])
    expect(outlineLevelRuns(at, 0, 1, 'ungroup')).toEqual([])
  })

  it('subtotal rows land below each group and a Grand Total closes the range', () => {
    const groups = subtotalGroups(['East', 'East', 'West'])
    expect(groups).toEqual([
      { label: 'East', start: 0, end: 1 },
      { label: 'West', start: 2, end: 2 },
    ])
    // the editor's own result (e2e/web/sheets-agent-ops.spec.ts): A4 East Total over B2:B3, A7 Grand Total
    expect(subtotalRows(0, groups)).toEqual([
      { row: 3, label: 'East Total', from: 1, to: 2 },
      { row: 5, label: 'West Total', from: 4, to: 4 },
      { row: 6, label: 'Grand Total', from: 1, to: 5 },
    ])
    expect(subtotalFormula(9, 'B', 1, 2)).toBe('=SUBTOTAL(9,$B$2:$B$3)')
  })

  it('text to columns splits as the editor does', () => {
    expect(splitFields('a,1,2.5', 'comma')).toEqual(['a', 1, 2.5])
    expect(splitFields('x;;y', 'semicolon')).toEqual(['x', null, 'y'])
    expect(splitFields('x  y', 'space', undefined, true)).toEqual(['x', 'y'])
    expect(splitFields('a|b', 'custom', '|')).toEqual(['a', 'b'])
    expect(splitFields('abc', 'comma')).toBeNull()
    // an identifier past 15 digits is text, or its last digits would be lost
    expect(splitFields('12345678901234567890,-1234567890123456,123456789012345', 'comma')).toEqual([
      '12345678901234567890',
      '-1234567890123456',
      123456789012345,
    ])
  })
})
