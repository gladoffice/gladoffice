// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Batch convert map's arrows: one routed arrow per target box (docs/spec/conversions.md, 10.8).
import { afterEach, describe, expect, it } from 'vitest'
import { mountConvertMap } from '../src/convert-map-core.js'
import { routeToBoxes } from '../src/convert-map-route.js'

type Box = [string, number, number, number, number, [string, number, number, number, number][]]
/**
 * Four boxes: A (the chosen docx and its own target odt) and B in the top row, C at the top
 * right behind B, D under A. B's chip xlsx sits on the straight line from docx to C.
 */
const BOXES: Box[] = [
  [
    'A',
    0,
    0,
    120,
    80,
    [
      ['docx', 10, 30, 50, 50],
      ['odt', 60, 30, 100, 50],
    ],
  ],
  ['B', 140, 0, 260, 80, [['xlsx', 150, 30, 250, 50]]],
  ['C', 280, 0, 400, 80, [['pdf', 290, 30, 330, 50]]],
  ['D', 0, 140, 120, 220, [['png', 10, 170, 50, 190]]],
]
const TO: Record<string, string[]> = { docx: ['odt', 'pdf', 'png'] }

function setup(minLength = 0, layout = BOXES) {
  document.body.innerHTML = `<div class="cmap"><svg class="cmap-arrows"></svg>${layout
    .map(
      ([name, , , , , chips]) =>
        `<div class="cmap-box" data-box="${name}"><h3>${name}</h3><ul>${chips
          .map(
            ([ext]) =>
              `<li class="cmap-node" data-ext="${ext}"><button data-ext="${ext}">.${ext}</button></li>`,
          )
          .join('')}</ul></div>`,
    )
    .join('')}</div>`
  const at = (el: Element, l: number, t: number, r: number, b: number) => {
    ;(el as HTMLElement).getBoundingClientRect = () =>
      ({ left: l, top: t, right: r, bottom: b, width: r - l, height: b - t }) as DOMRect
  }
  const map = document.querySelector<HTMLElement>('.cmap')!
  at(map, 0, 0, 400, 220)
  for (const [name, l, t, r, b, chips] of layout) {
    const box = document.querySelector(`[data-box="${name}"]`)!
    at(box, l, t, r, b)
    at(box.querySelector('h3')!, l + 6, t + 4, l + 40, t + 16)
    for (const [ext, cl, ct, cr, cb] of chips)
      at(document.querySelector(`.cmap-node[data-ext="${ext}"]`)!, cl, ct, cr, cb)
  }
  const api = mountConvertMap({
    map,
    targets: (ext) => TO[ext] ?? [],
    narrow: { matches: false } as MediaQueryList,
    minLength,
    route: routeToBoxes,
  })
  document.querySelector<HTMLElement>('button[data-ext="docx"]')!.click()
  return { map, api }
}

/** the points a path passes through: its M and L ends and its corner controls */
const pointsOf = (d: string) =>
  [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const)

afterEach(() => {
  document.body.innerHTML = ''
})

describe('convert map routes', () => {
  it('one arrow goes to each target box but the chosen one, around the chips between', () => {
    const { map, api } = setup()
    const paths = [...map.querySelectorAll('path.a')].map((p) => p.getAttribute('d')!)
    // C and D; odt shares the chosen box
    expect(paths).toHaveLength(2)
    const xlsx = { l: 150 - 2, t: 30 - 2, r: 250 + 2, b: 50 + 2 }
    for (const d of paths) {
      const pts = pointsOf(d)
      for (let k = 1; k < pts.length; k++)
        for (let s = 0; s <= 40; s++) {
          const x = pts[k - 1][0] + ((pts[k][0] - pts[k - 1][0]) * s) / 40
          const y = pts[k - 1][1] + ((pts[k][1] - pts[k - 1][1]) * s) / 40
          expect(x > xlsx.l && x < xlsx.r && y > xlsx.t && y < xlsx.b, `${d} at ${x},${y}`).toBe(
            false,
          )
        }
    }
    // each ends on its box's edge, away from the corners
    const onEdge = (
      [x, y]: readonly [number, number],
      l: number,
      t: number,
      r: number,
      b: number,
    ) =>
      ((x === l || x === r) && y >= t + 16 && y <= b - 16) ||
      ((y === t || y === b) && x >= l + 16 && x <= r - 16)
    const ends = paths.map((d) => pointsOf(d).at(-1)!)
    expect(ends.some((e) => onEdge(e, 280, 0, 400, 80))).toBe(true)
    expect(ends.some((e) => onEdge(e, 0, 140, 120, 220))).toBe(true)
    api.destroy()
  })

  it('a box no route reaches gets a short straight arrow to its nearest edge', () => {
    // D is too small for an end away from its corners, so the search finds no way to it
    const small: Box[] = [...BOXES.slice(0, 3), ['D', 0, 140, 30, 170, [['png', 4, 158, 26, 168]]]]
    const { map, api } = setup(48, small)
    const paths = [...map.querySelectorAll('path.a')].map((p) => p.getAttribute('d')!)
    expect(paths).toHaveLength(2)
    const short = paths.map(pointsOf).find((points) => points.length === 2)!
    // from the chosen chip's side (its centre is 30, 40), 48 px long, to D's top edge
    expect(short[1]).toEqual([30, 140])
    expect(short[0]![0]).toBeCloseTo(30)
    expect(short[0]![1]).toBeCloseTo(92)
    api.destroy()
  })

  it('a route shorter than the minimum length is not drawn', () => {
    // D is about 90 px away along its route, C several hundred
    const { map, api } = setup(120)
    expect(map.querySelectorAll('path.a')).toHaveLength(1)
    api.destroy()
  })
})
