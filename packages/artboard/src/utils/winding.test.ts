// SPDX-License-Identifier: Apache-2.0
// Pieces of one path (docs/spec/svg-asset-library.md, 13): a nonzero fill draws the overlap
// of two pieces as a hole only where the pieces are meant as one.
import { describe, expect, it } from 'vitest'
import { flatten, signedArea } from './drawnPath'
import { thereAndBack, unitedWinding } from './winding'

/** the nonzero winding number of a point under a path (its pieces as polylines) */
function winding(d: string, x: number, y: number): number {
  let w = 0
  for (const p of flatten(d)) {
    const n = p.x.length
    for (let i = 0; i < n; i++) {
      const [x0, y0, x1, y1] = [p.x[i]!, p.y[i]!, p.x[(i + 1) % n]!, p.y[(i + 1) % n]!]
      const side = (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0)
      if (y0 <= y && y1 > y && side > 0) w++
      else if (y0 > y && y1 <= y && side < 0) w--
    }
  }
  return w
}

const filled = (d: string, x: number, y: number) => winding(d, x, y) !== 0

const ring = (d: string) => {
  const p = flatten(d)[0]!
  return p.x.flatMap((x, i) => [x, p.y[i]!])
}

// clockwise on screen (y down)
const square = (x: number, y: number, s: number) =>
  `M${x} ${y}L${x + s} ${y}L${x + s} ${y + s}L${x} ${y + s}Z`
// counter-clockwise on screen, as the converter writes a circle (sweep 0)
const circle = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`

it('a line there and back has no area, alone or over one', () => {
  const line = 'M10 50C10 10 90 10 90 50'
  expect(thereAndBack(line)).toBe(`${line}M90 50C90 10 10 10 10 50`)
  expect(filled(line, 50, 40)).toBe(true)
  expect(filled(thereAndBack(line), 50, 40)).toBe(false)
  // run against the area, the line alone would leave a hole
  expect(filled(`${circle(50, 50, 50)}${thereAndBack(line)}`, 50, 40)).toBe(true)
})

describe('unitedWinding', () => {
  it('two overlapping pieces that run opposite ways fill their overlap', () => {
    // the chemist's hair and the bun it overlaps, joined into one path
    const d = `${square(30, 0, 70)} ${circle(30, 35, 25)}`
    expect(filled(d, 40, 35)).toBe(false)
    const out = unitedWinding(d)
    expect(filled(out, 40, 35)).toBe(true)
    expect(filled(out, 10, 35)).toBe(true)
    expect(filled(out, 80, 50)).toBe(true)
    expect(filled(out, 10, 5)).toBe(false)
    // the largest piece keeps its direction
    expect(Math.sign(signedArea(ring(out)))).toBe(Math.sign(signedArea(ring(square(30, 0, 70)))))
  })

  it('a second run turns nothing', () => {
    // a chain: the bun overlaps the hair and a smaller counter-clockwise piece that misses it
    const chain = `${square(30, 0, 70)} ${circle(30, 35, 25)} ${circle(15, 62, 10)}`
    const once = unitedWinding(chain)
    expect(filled(once, 15, 54)).toBe(true)
    expect(unitedWinding(once)).toBe(once)
  })

  it('a piece inside another stays a hole', () => {
    const d = `${square(0, 0, 100)} ${circle(50, 50, 20)}`
    expect(filled(d, 50, 50)).toBe(false)
    expect(unitedWinding(d)).toBe(d)
  })

  it('a ring inside a turned piece turns with it and stays a hole', () => {
    // a counter-clockwise disc with a clockwise hole, overlapping a larger clockwise square
    const d = `${square(45, 0, 110)} ${circle(50, 40, 35)} ${square(20, 30, 15)}`
    expect(filled(d, 27, 40)).toBe(false)
    expect(filled(d, 80, 40)).toBe(false)
    const out = unitedWinding(d)
    expect(filled(out, 17, 40)).toBe(true)
    expect(filled(out, 80, 40)).toBe(true)
    expect(filled(out, 27, 40)).toBe(false)
  })

  it('pieces that do not overlap and evenodd paths are left as they are', () => {
    const apart = `${square(0, 0, 10)} ${circle(50, 50, 10)}`
    expect(unitedWinding(apart)).toBe(apart)
    const overlap = `${square(30, 0, 70)} ${circle(30, 35, 25)}`
    expect(unitedWinding(overlap, 'evenodd')).toBe(overlap)
    expect(unitedWinding(square(0, 0, 10))).toBe(square(0, 0, 10))
  })

  it('a path of thousands of separate pieces is checked in well under a second', () => {
    // template validation runs this on every filled shape of every template (pixel art joins
    // thousands of cells): pieces whose boxes do not meet are never compared point by point
    let d = ''
    for (let i = 0; i < 2000; i++) {
      const [x, y] = [(i % 50) * 3, Math.floor(i / 50) * 3]
      d +=
        i % 2
          ? `M${x} ${y}L${x + 2} ${y}L${x + 2} ${y + 2}L${x} ${y + 2}Z`
          : `M${x} ${y}L${x} ${y + 2}L${x + 2} ${y + 2}L${x + 2} ${y}Z`
    }
    const start = performance.now()
    expect(unitedWinding(d)).toBe(d)
    // Hang guard: 2,000 pieces compared point by point, pair by pair, take far longer
    expect(performance.now() - start).toBeLessThan(1000)
  })
})
