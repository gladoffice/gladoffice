// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { presetPath } from '../../src/preset-geometry'

const points = (d: string) => [...d.matchAll(/L ([-\d.]+) ([-\d.]+)/g)].map((m) => [+m[1]!, +m[2]!])

it('a rounded speech bubble is one outline with its tail on the edge that faces the tip', () => {
  const at = (adj1: number, adj2: number) =>
    presetPath('wedgeRoundRectCallout', 240, 120, { adj1, adj2 })!.path!
  // the file format's default: from the bottom edge, left of the middle
  const below = at(-20833, 62500)
  expect(below.match(/M /g)).toHaveLength(1)
  expect(below.endsWith('Z')).toBe(true)
  const p = points(below)
  const tip = p.findIndex(([, y]) => y === 135)
  expect([p[tip - 1], p[tip], p[tip + 1]]).toEqual([
    [100, 120],
    [70, 135],
    [40, 120],
  ])
  // a tip far to the right leaves from the right edge, one above from the top
  const right = points(at(80000, 10000))
  expect(right[right.findIndex(([x]) => x! > 240) - 1]).toEqual([240, 70])
  const above = points(at(20000, -90000))
  expect(above[above.findIndex(([, y]) => y! < 0) - 1]).toEqual([140, 0])
})
