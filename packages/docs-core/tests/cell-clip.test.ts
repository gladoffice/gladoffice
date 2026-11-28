// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { TableCell, TableModel } from '@gladoffice/docx-engine'
import { cellClipTwips } from '../src/editor/convert/to-pm'

const cell = {} as TableCell
const model = (rules: Array<'exact' | 'atLeast' | null>, heights: number[]) =>
  ({
    rows: rules.map(() => [cell]),
    rowHeightRules: rules,
    rowHeightsTwips: heights,
  }) as unknown as TableModel

describe('exact row clipping', () => {
  // tdf128959: three exact 340-twip rows under one merged cell
  it('a merged cell over exact rows clips at their summed height', () => {
    expect(cellClipTwips(model(['exact', 'exact', 'exact'], [340, 340, 340]), 0, cell, 3)).toBe(
      1020,
    )
    // one row that may grow: the merged cell is not clipped
    expect(
      cellClipTwips(model(['exact', 'atLeast', 'exact'], [340, 340, 340]), 0, cell, 3),
    ).toBeNull()
    // a single exact row keeps its own clip
    expect(cellClipTwips(model(['exact'], [340]), 0, cell, 1)).toBe(340)
  })
})
