// SPDX-License-Identifier: Apache-2.0
// A new chart's size (docs/spec/conversions.md, Charts on the page).
import { describe, expect, it } from 'vitest'

import { buildChartVisual } from '../src/domain/chart-visual'

const EMU_PER_PX = 9525

function chartWidthPx(columnWidthPx?: (column: number) => number): number {
  const { anchor } = buildChartVisual({
    id: 'c',
    sheetId: 's',
    sheetName: 'Forecast',
    chartType: 'column',
    dataRange: 'A1:B3',
    anchorCell: 'A17',
    values: [
      ['Month', 'Revenue'],
      ['Jan', 1],
      ['Feb', 2],
    ],
    ...(columnWidthPx ? { columnWidthPx } : {}),
  })
  const width = columnWidthPx ?? (() => 64)
  let px = anchor.toColumnOffset / EMU_PER_PX - anchor.fromColumnOffset / EMU_PER_PX
  for (let column = anchor.fromColumn; column < anchor.toColumn; column += 1) px += width(column)
  return px
}

describe('addChart size', () => {
  it('a new chart is as wide over wide columns as over default ones', () => {
    expect(chartWidthPx()).toBe(448)
    expect(chartWidthPx(() => 110)).toBe(448)
    expect(chartWidthPx((column) => (column < 5 ? 120 : 64))).toBe(448)
  })
})
