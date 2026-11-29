// SPDX-License-Identifier: Apache-2.0
// docs/spec/fonts.md, Font substitution notice
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  fontNoticeKey,
  fontSubstitutions,
  needsFontNotice,
  ownFaces,
  substituteFor,
} from '../src/substitution'
import { resetDeviceFonts } from '../src/device'

const nothingHere = { own: () => false }

describe('the font substitution resolver', () => {
  it('a family is drawn by its own face, a metric-compatible face or a different look', () => {
    const here = {
      own: (f: string) => f === 'Lato' || f === 'Segoe UI',
      fallback: (f: string) => (f === 'MS Gothic' ? 'Hiragino Sans' : undefined),
    }
    // its own face: a GladOffice font, an installed one
    expect(substituteFor('Lato', here)).toBeNull()
    expect(substituteFor('Segoe UI', here)).toBeNull()
    // metric-compatible: same widths, whatever the spelling
    expect(substituteFor('Calibri', here)).toEqual({
      family: 'Calibri',
      face: 'Carlito',
      sameWidths: true,
    })
    expect(substituteFor('times new roman', here)).toEqual({
      family: 'times new roman',
      face: 'Liberation Serif',
      sameWidths: true,
    })
    // the editor's alias face, or the browser's own choice: a different look
    expect(substituteFor('MS Gothic', here)).toEqual({
      family: 'MS Gothic',
      face: 'Hiragino Sans',
      sameWidths: false,
    })
    expect(substituteFor('Foo Sans', here)).toEqual({
      family: 'Foo Sans',
      face: null,
      sameWidths: false,
    })
    // an installed Office family draws itself
    expect(substituteFor('Calibri', { own: (f) => f === 'Calibri' })).toBeNull()
    // generic families and blanks are never listed
    expect(substituteFor('sans-serif', nothingHere)).toBeNull()
    expect(substituteFor('  ', nothingHere)).toBeNull()
  })

  it('lists each family once, different looks first, then by name', () => {
    expect(
      fontSubstitutions(['Calibri', 'Zed', 'Arial', 'calibri', 'Foo Sans', 'serif'], nothingHere),
    ).toEqual([
      { family: 'Foo Sans', face: null, sameWidths: false },
      { family: 'Zed', face: null, sameWidths: false },
      { family: 'Arial', face: 'Liberation Sans', sameWidths: true },
      { family: 'Calibri', face: 'Carlito', sameWidths: true },
    ])
  })

  it('only metric-compatible substitutions need no notice; a real one lists them all', () => {
    const metricOnly = fontSubstitutions(['Calibri', 'Cambria', 'Courier New'], nothingHere)
    expect(metricOnly).toHaveLength(3)
    expect(needsFontNotice(metricOnly)).toBe(false)
    expect(needsFontNotice([])).toBe(false)
    const mixed = fontSubstitutions(['Calibri', 'Foo Sans'], nothingHere)
    expect(needsFontNotice(mixed)).toBe(true)
    expect(mixed.map((s) => s.family)).toEqual(['Foo Sans', 'Calibri'])
  })

  it('Calibri Light is drawn in Carlito with the same widths and needs no notice', () => {
    // owner decision, 2026-11-29: Calibri Light is treated as Calibri
    expect(substituteFor('Calibri Light', nothingHere)).toEqual({
      family: 'Calibri Light',
      face: 'Carlito',
      sameWidths: true,
    })
    expect(substituteFor('calibri light', nothingHere)?.sameWidths).toBe(true)
    // an installed Calibri Light draws itself
    expect(substituteFor('Calibri Light', { own: (f) => f === 'Calibri Light' })).toBeNull()
    // the default Office theme's two fonts: no notice; a real different look still shows it
    const officeTheme = fontSubstitutions(['Calibri Light', 'Calibri'], nothingHere)
    expect(officeTheme).toHaveLength(2)
    expect(needsFontNotice(officeTheme)).toBe(false)
    expect(fontNoticeKey(officeTheme)).toBe('')
    expect(needsFontNotice(fontSubstitutions(['Calibri Light', 'Foo Sans'], nothingHere))).toBe(
      true,
    )
    // the other cuts and look-alikes are not grouped with it
    for (const family of ['Cambria Math', 'Arial Narrow', 'Aptos Narrow', 'Calibri Bold'])
      expect(substituteFor(family, nothingHere)?.sameWidths, family).toBe(false)
  })

  it('the notice key changes only with the different-look families', () => {
    const key = (...families: string[]) => fontNoticeKey(fontSubstitutions(families, nothingHere))
    expect(key('Foo Sans', 'Bar Serif')).toBe(key('Bar Serif', 'foo sans', 'Calibri'))
    expect(key('Foo Sans')).not.toBe(key('Foo Sans', 'Bar Serif'))
    expect(key('Calibri')).toBe('')
  })
})

describe('own faces here', () => {
  afterEach(() => {
    resetDeviceFonts()
    vi.unstubAllGlobals()
  })

  it('a GladOffice font, an installed font and the caller’s own fonts draw themselves', async () => {
    const installed = new Set(['Segoe UI'])
    class FakeFace {
      constructor(
        _family: string,
        private src: string,
      ) {}
      load() {
        const name = /local\("(.*)"\)/.exec(this.src)?.[1] ?? ''
        return installed.has(name) ? Promise.resolve(this) : Promise.reject(new Error('no'))
      }
    }
    vi.stubGlobal('FontFace', FakeFace)
    const own = await ownFaces(
      ['Lato', 'Segoe UI', 'Foo Sans', 'Deck Font'],
      (f) => f === 'Deck Font',
    )
    expect(['Lato', 'Segoe UI', 'Foo Sans', 'Deck Font'].map(own)).toEqual([
      true,
      true,
      false,
      true,
    ])
  })
})
