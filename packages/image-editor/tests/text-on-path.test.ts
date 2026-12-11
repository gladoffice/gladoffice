// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { Layer } from '../src/pixels'
import { alongPath, pathAt } from '../src/text/on-path'

describe('type on a path', () => {
  it('characters on a path follow its direction and stop at its end', () => {
    // an L: 100 px right, then 50 px down
    const path = {
      closed: false,
      anchors: [
        { x: 0, y: 0, in: null, out: null, smooth: false },
        { x: 100, y: 0, in: null, out: null, smooth: false },
        { x: 100, y: 50, in: null, out: null, smooth: false },
      ],
    }
    const placed = alongPath(path, 10, [20, 20, 20, 20, 20, 20, 20, 20])
    // the first lies along the top, its left end at the offset, turned 0
    expect(placed[0]).toMatchObject({ index: 0, x: 10, y: 0 })
    expect(placed[0]!.angle).toBeCloseTo(0)
    // the fifth's middle (10 + 80 + 10 = 100 along) is past the corner: turned down
    expect(placed[4]!.angle).toBeCloseTo(Math.PI / 2)
    // 150 px of path from 10: seven characters of 20 fit, the eighth is not drawn
    expect(placed.map((p) => p.index)).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  it('a click on the work path with Text starts text on the path', () => {
    const a = (x: number, y: number) => ({ x, y, in: null, out: null, smooth: false })
    const work = { closed: false, anchors: [a(0, 10), a(40, 10)] }
    const shaped = {
      shape: {
        geometry: {
          kind: 'path' as const,
          paths: [{ closed: false, anchors: [a(0, 30), a(40, 30)] }],
        },
        fill: null,
        stroke: null,
      },
      visible: true,
    } as unknown as Layer
    // on the work path, 2 px off: its foot 15 px along, the text keeps a copy
    const hit = pathAt(work, [shaped], 15, 12, 4)!
    expect(hit.offset).toBeCloseTo(15)
    expect(hit.path).toEqual(work)
    expect(hit.path).not.toBe(work)
    // on a path shape layer's outline
    expect(pathAt(work, [shaped], 25, 29, 4)).toMatchObject({
      offset: 25,
      path: { anchors: [{ y: 30 }, { y: 30 }] },
    })
    // anywhere else: point text, as before
    expect(pathAt(work, [shaped], 25, 20, 4)).toBeNull()
    expect(pathAt(null, [{ ...shaped, visible: false } as Layer], 25, 29, 4)).toBeNull()
  })

  it('a closed path wraps once round from the offset', () => {
    const square = {
      closed: true,
      anchors: [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ].map(([x, y]) => ({ x: x!, y: y!, in: null, out: null, smooth: false })),
    }
    // 40 px round; from 30, two characters of 5 wrap onto the top edge
    const placed = alongPath(square, 30, [5, 5, 5, 5, 5, 5, 5, 5, 5])
    expect(placed).toHaveLength(8)
    expect(placed[2]).toMatchObject({ x: 0, y: 0 })
    expect(placed[2]!.angle).toBeCloseTo(0)
  })
})
