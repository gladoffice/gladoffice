// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { importStrip, readableList } from '../src/import-report'

describe('the strip above an opened .pptx', () => {
  it('lists slide numbers with separators in every language', () => {
    expect(readableList('en', ['1', '2', '3', '5'])).toBe('1, 2, 3, and 5')
    expect(readableList('zh', ['1', '2', '3', '5'])).toBe('1、2、3和5')
  })

  it('is not shown when Slides shows the deck as it is', () => {
    expect(importStrip(undefined)).toBeNull()
    expect(
      importStrip({
        compat: [],
        items: [{ code: 'placeholder.flattened', severity: 'info', slide: 0, count: 2 }],
      }),
    ).toBeNull()
  })

  it('groups what looks different, with slide numbers from 1', () => {
    expect(
      importStrip({
        compat: [],
        items: [
          { code: 'text.vertical-align', severity: 'approx', slide: 2, count: 1 },
          { code: 'text.bullet', severity: 'approx', slide: 0, count: 1 },
          { code: 'picture.stretched-crop', severity: 'approx', slide: 0, count: 3 },
          { code: 'master.decorations', severity: 'info', slide: 1, count: 1 },
        ],
      }),
    ).toEqual({
      details: [
        { key: 'importText', slides: [1, 3] },
        { key: 'importPictures', slides: [1] },
      ],
      fonts: [],
    })
  })

  it('lists what the editor cannot edit yet with the objects it cannot show', () => {
    expect(
      importStrip({
        compat: [
          { code: 'chart', slide: 3 },
          { code: 'smartart', slide: 0 },
        ],
        items: [],
      })?.details,
    ).toEqual([{ key: 'importObjects', slides: [1, 4] }])
  })

  it('names the fonts shown in a similar font', () => {
    expect(importStrip({ compat: [], items: [], fonts: ['Aptos', 'Segoe UI'] })).toEqual({
      details: [],
      fonts: ['Aptos', 'Segoe UI'],
    })
  })
})
