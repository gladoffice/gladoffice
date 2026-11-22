// SPDX-License-Identifier: MIT
// Joins keep the paint order (docs/spec/svg-asset-library.md, 13).
import { describe, expect, it } from 'vitest'
import { mergeAllByStyle } from './merge-by-style.mjs'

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
})
