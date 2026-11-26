// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { TableModel } from '@gladoffice/docx-engine'
import { expandAutofitColWidths } from '@gladoffice/docs-core/editor/convert'

// half an em per character: a 10-character word is 5 x the font size in px
const metrics = {
  measure: (text: string, style: { fontSizePx: number }) => text.length * style.fontSizePx * 0.5,
  metrics: () => ({ ascent: 0, descent: 0, lineHeight: 0 }),
}

// 'classified' at 9 pt (12 px): 60 px = 900 twips + 2 x 57 margins = 1014 twips fits the
// saved 1020; at the 10 pt default it would need 66.7 px = 1000 + 114 = 1114 twips
const model = (runSize?: number): TableModel => ({
  rows: [
    [
      {
        paras: ['classified'],
        richParas: [
          {
            styleId: 'TableText',
            runs: [{ text: 'classified', ...(runSize ? { sizeHalfPoints: runSize } : {}) }],
          },
        ],
      },
      { paras: ['x'] },
    ],
  ],
  colWidthsTwips: [1020, 4000],
  cellMarTwips: { left: 57, right: 57 },
  autoLayout: true,
  layoutGrid: true,
})

const defaults = {
  sizeHalfPoints: 20,
  paraStyles: new Map([['TableText', { sizeHalfPoints: 18 }]]),
}

describe('autofit min-content in the paragraph style font', () => {
  it('a cell word is measured at its paragraph style size', () => {
    const m = model()
    expect(expandAutofitColWidths(m, 9638, 9638, metrics, false, false, defaults)).toBe(m)
    // without the style the 10 pt default widens the column
    const plain = expandAutofitColWidths(m, 9638, 9638, metrics, false, false, {
      sizeHalfPoints: 20,
    })
    expect(plain.colWidthsTwips![0]).toBe(1114)
  })

  it("a run's own size still wins over its paragraph style", () => {
    const m = model(20)
    const grown = expandAutofitColWidths(m, 9638, 9638, metrics, false, false, defaults)
    expect(grown.colWidthsTwips![0]).toBe(1114)
  })
})
