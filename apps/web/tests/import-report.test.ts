// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { importStrip, readableList } from '../src/import-report'

describe('the strip above an opened .pptx', () => {
  it('lists slide numbers with separators in every language', () => {
    expect(readableList('en', ['1', '2', '3', '5'])).toBe('1, 2, 3, and 5')
    expect(readableList('zh', ['1', '2', '3', '5'])).toBe('1、2、3和5')
  })

  it('has no details when the new Slides shows the deck as it is', () => {
    expect(importStrip(undefined)).toBeNull()
    expect(
      importStrip({
        mode: 'new',
        compat: [],
        items: [{ code: 'placeholder.flattened', severity: 'info', slide: 0, count: 2 }],
      }),
    ).toEqual({ kind: 'imported', features: [], details: [], fonts: [] })
  })

  it('groups what looks different, with slide numbers from 1', () => {
    expect(
      importStrip({
        mode: 'new',
        compat: [],
        items: [
          { code: 'text.vertical-align', severity: 'approx', slide: 2, count: 1 },
          { code: 'text.bullet', severity: 'approx', slide: 0, count: 1 },
          { code: 'picture.stretched-crop', severity: 'approx', slide: 0, count: 3 },
          { code: 'master.decorations', severity: 'info', slide: 1, count: 1 },
        ],
      }),
    ).toEqual({
      kind: 'imported',
      features: [],
      details: [
        { key: 'importText', slides: [1, 3] },
        { key: 'importPictures', slides: [1] },
      ],
      fonts: [],
    })
  })

  it('names what needs compatibility mode, once each', () => {
    expect(
      importStrip({
        mode: 'compat',
        compat: [
          { code: 'chart', slide: 0 },
          { code: 'chart', slide: 4 },
          { code: 'morph', slide: 1 },
        ],
        items: [],
      }),
    ).toEqual({
      kind: 'compat',
      features: ['compat_chart', 'compat_morph'],
      details: [],
      fonts: [],
    })
    // chosen by the user: nothing to name
    expect(importStrip({ mode: 'compat', compat: [], items: [] })).toEqual({
      kind: 'compat',
      features: [],
      details: [],
      fonts: [],
    })
  })

  it('a deck opened in the new Slides anyway lists the objects it cannot show', () => {
    expect(
      importStrip({ mode: 'new', compat: [{ code: 'chart', slide: 3 }], items: [] })?.details,
    ).toEqual([{ key: 'importObjects', slides: [4] }])
  })

  it('names the fonts shown in a similar font', () => {
    expect(
      importStrip({ mode: 'new', compat: [], items: [], fonts: ['Aptos', 'Segoe UI'] }),
    ).toEqual({ kind: 'imported', features: [], details: [], fonts: ['Aptos', 'Segoe UI'] })
  })
})
