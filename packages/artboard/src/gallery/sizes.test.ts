// SPDX-License-Identifier: Apache-2.0
// The gallery's size filter (docs/spec/shell.md, Home › Templates › Gallery filters).
import { describe, expect, it } from 'vitest'
import type { TemplateMeta } from '../types'
import {
  ALL_SIZES,
  SIZE_FORMATS,
  formatOf,
  shownSize,
  sizeOptions,
  thisSize,
  withSize,
} from './sizes'

const meta = (id: string, width: number, height: number) =>
  ({ id, name: id, category: 'poster', tags: [], width, height, palette: [] }) as TemplateMeta
const size = (s: string) => {
  const [w, h] = s.split('x').map(Number)
  return { width: w!, height: h! }
}

describe('size formats', () => {
  it('the sizes most templates have are named formats, by use and aspect', () => {
    const expected: Record<string, string> = {
      '1920x1080': 'slide-16-9',
      '1280x720': 'youtube-thumbnail',
      '1080x1920': 'story-9-16',
      '1440x900': 'web-page',
      '1080x1080': 'square-post',
      '816x1056': 'us-letter',
      '390x844': 'mobile-screen',
      '794x1123': 'a4-portrait',
      '816x1123': 'a4-portrait',
      '559x794': 'a4-portrait',
      '1080x1350': 'portrait-4-5',
      '1123x794': 'a4-landscape',
      '1296x1728': 'poster',
      '1240x1754': 'poster',
      '1000x1400': 'card-5-7',
      '1400x1000': 'card-5-7',
      '800x2000': 'long-page',
      '800x2742': 'long-page',
      '500x500': 'logo',
      '525x300': 'business-card',
      '1050x600': 'business-card',
      '1500x500': 'banner',
      '600x1100': 'email',
      '600x1935': 'email',
      '1100x1400': 'other',
      '1440x1080': 'other',
    }
    for (const [s, id] of Object.entries(expected)) expect(formatOf(size(s)), s).toBe(id)
  })

  it('every size is in one format at most, and about fifteen formats are named', () => {
    const sizes = SIZE_FORMATS.flatMap((f) => f.sizes)
    expect(new Set(sizes).size).toBe(sizes.length)
    expect(SIZE_FORMATS.length).toBeGreaterThanOrEqual(12)
    expect(SIZE_FORMATS.length).toBeLessThanOrEqual(18)
  })
})

describe('the size filter', () => {
  const list = [
    meta('slide', 1920, 1080),
    meta('a4', 794, 1123),
    meta('a4b', 816, 1123),
    meta('post', 1080, 1080),
    meta('odd', 1100, 1400),
  ]
  const ids = (l: TemplateMeta[]) => l.map((m) => m.id)

  it('filters by orientation or by format; All sizes keeps every template', () => {
    expect(ids(withSize(list, 'all'))).toEqual(ids(list))
    expect(ids(withSize(list, 'o:portrait'))).toEqual(['a4', 'a4b', 'odd'])
    expect(ids(withSize(list, 'f:a4-portrait'))).toEqual(['a4', 'a4b'])
    expect(ids(withSize(list, 'f:other'))).toEqual(['odd'])
  })

  it('lists All sizes, the orientations and formats with templates and their counts, Other sizes last', () => {
    expect(sizeOptions(list).map((o) => `${o.value} ${o.count}`)).toEqual([
      'all 5',
      'o:portrait 3',
      'o:landscape 1',
      'o:square 1',
      'f:slide-16-9 1',
      'f:square-post 1',
      'f:a4-portrait 2',
      'f:other 1',
    ])
    // a chosen option stays at 0
    expect(sizeOptions([], 'f:poster').map((o) => `${o.value} ${o.count}`)).toEqual([
      'all 0',
      'f:poster 0',
    ])
  })

  it('an exact size keeps only templates of those dimensions and is listed while chosen', () => {
    const list = [meta('a', 525, 300), meta('b', 1050, 600), meta('c', 525, 300)]
    expect(withSize(list, 's:525x300').map((m) => m.id)).toEqual(['a', 'c'])
    const exact = sizeOptions(list, 's:525x300').filter((o) => o.value === 's:525x300')
    expect(exact).toEqual([
      { value: 's:525x300', label: '525 × 300 px', raw: true, count: 2, tier: 'all' },
    ])
    // not chosen, an exact size is not an option
    expect(sizeOptions(list).some((o) => o.value.startsWith('s:'))).toBe(false)
    expect(sizeOptions([], 's:9x9').find((o) => o.value === 's:9x9')?.count).toBe(0)
  })

  it("This size keeps the open design's shape, and every size when there is none", () => {
    // A4 at another resolution has the A4 shape; Letter's width on A4's height has not
    expect(ids(withSize(list, thisSize({ width: 1588, height: 2246 })))).toEqual(['a4'])
    const options = sizeOptions(list, ALL_SIZES, { width: 794, height: 1123 })
    expect(options.slice(0, 2).map((o) => `${o.value} ${o.label} ${o.count}`)).toEqual([
      'all All sizes 5',
      'a:794x1123 This size 1',
    ])
    // without an editor's document there is no This size
    expect(sizeOptions(list).some((o) => o.value.startsWith('a:'))).toBe(false)
    // a shape no template has shows every size
    expect(shownSize(list, thisSize({ width: 100, height: 900 }))).toBe(ALL_SIZES)
    expect(shownSize(list, thisSize({ width: 794, height: 1123 }))).toBe('a:794x1123')
    expect(shownSize(list, 'f:poster')).toBe('f:poster')
  })
})
