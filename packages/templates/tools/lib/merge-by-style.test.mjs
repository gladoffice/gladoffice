// SPDX-License-Identifier: MIT
// Joins keep the paint order (docs/spec/svg-asset-library.md, 13).
import { describe, expect, it } from 'vitest'
import { mergeAllByStyle, mergeChildren } from './merge-by-style.mjs'

const box = (id, fill, x, y, w = 10, h = 10) => ({
  id,
  type: 'shape',
  fill,
  x,
  y,
  width: w,
  height: h,
  path: 'M0 0L100 0L100 100L0 100Z',
})

describe('joining a figure by style', () => {
  it('a style is never joined across a shape painted between its pieces that covers one of them', () => {
    // the grandmother: grey shoe low, blue trousers over it, the face, grey hair over the face
    const kids = [
      box('shoe', '#ccc', 0, 90),
      box('trousers', '#36c', 0, 50, 10, 45),
      box('face', '#d2a', 0, 0),
      box('hair', '#ccc', 0, 0, 10, 4),
    ]
    const out = mergeAllByStyle(kids)
    expect(out.map((s) => s.id)).toEqual(['shoe', 'trousers', 'face', 'hair'])
  })

  it('pieces of one style join when nothing painted between them covers the later one', () => {
    const kids = [box('a', '#ccc', 0, 0), box('b', '#36c', 50, 50), box('c', '#ccc', 20, 0)]
    const out = mergeAllByStyle(kids)
    expect(out.map((s) => s.id)).toEqual(['a', 'b'])
    expect(out[0].path.match(/M/g)).toHaveLength(2)
    expect([out[0].x, out[0].y, out[0].width, out[0].height]).toEqual([0, 0, 30, 10])
  })

  it('a shape that cannot join keeps its place, as does every element that is not a shape', () => {
    const group = { id: 'g', type: 'group', x: 0, y: 0, width: 10, height: 10, children: [] }
    const kids = [box('a', '#ccc', 0, 0), group, box('b', '#ccc', 0, 0)]
    expect(mergeAllByStyle(kids).map((s) => s.id)).toEqual(['a', 'g', 'b'])
  })

  it('overlapping pieces of a layered paint never join, apart ones do', () => {
    const half = (id, x, extra = {}) => ({ ...box(id, '#000', x, 0), opacity: 0.5, ...extra })
    // their overlap is 0.75 opaque; one joined path would paint it 0.5
    for (const join of [mergeAllByStyle, mergeChildren]) {
      expect(join([half('a', 0), half('b', 5)]).map((s) => s.id)).toEqual(['a', 'b'])
      expect(join([half('a', 0), half('b', 50)]).map((s) => s.id)).toEqual(['a'])
    }
    const layered = [
      { fill: '#00000080' },
      { fill: 'rgba(0, 0, 0, 0.5)' },
      { blend: 'multiply' },
      { fillRule: 'evenodd' },
      { stroke: '#fff', strokeWidth: 2 },
    ]
    for (const extra of layered) {
      const pair = [0, 5].map((x, i) => ({ ...box(`p${i}`, '#000', x, 0), ...extra }))
      expect(mergeAllByStyle(pair).map((s) => s.id), JSON.stringify(extra)).toEqual(['p0', 'p1'])
    }
    // opaque pieces of one paint still join where they overlap
    for (const fill of ['#000', '#000000', '#000000ff'])
      expect(mergeAllByStyle([box('a', fill, 0, 0), box('b', fill, 5, 0)]), fill).toHaveLength(1)
  })
})
