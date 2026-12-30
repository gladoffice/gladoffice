// SPDX-License-Identifier: Apache-2.0
// Path operations (docs/spec/svg-effects.md, Path operations).
import { describe, expect, it } from 'vitest'
import { loadClipper } from '../agent/boolean'
import { offsetPathData } from '../agent/path-offset'
import { parseEditablePath, serializeEditablePath } from './path-edit'
import { breakAtAnchor, joinEndpoints, reversePath, simplifiableAnchors } from './path-ops'

const edit = (d: string) => parseEditablePath(d)!
const out = serializeEditablePath

describe('path operations', () => {
  it('reverse draws an open path from its end and a closed one the other way round', () => {
    expect(out(reversePath(edit('M0 0 L10 0 C15 0 20 5 20 10')))).toBe(
      'M20 10 C20 5 15 0 10 0 L0 0',
    )
    expect(out(reversePath(edit('M0 0 L10 0 L10 10 Z')))).toBe('M0 0 L10 10 L10 0 Z')
  })

  it('break splits an open path at an inner anchor and opens a closed one there', () => {
    expect(out(breakAtAnchor(edit('M0 0 L10 0 L20 0'), { subpath: 0, index: 1 }))).toBe(
      'M0 0 L10 0 M10 0 L20 0',
    )
    expect(out(breakAtAnchor(edit('M0 0 L10 0 L10 10 Z'), { subpath: 0, index: 1 }))).toBe(
      'M10 0 L10 10 L0 0 L10 0',
    )
  })

  it('join closes one open subpath or links two with a line, merging ends on one point', () => {
    expect(
      out(
        joinEndpoints(
          edit('M0 0 L10 0 L10 10'),
          { subpath: 0, index: 0 },
          { subpath: 0, index: 2 },
        ),
      ),
    ).toBe('M0 0 L10 0 L10 10 Z')
    expect(
      out(
        joinEndpoints(
          edit('M0 0 L10 0 M30 0 L20 0'),
          { subpath: 0, index: 1 },
          { subpath: 1, index: 1 },
        ),
      ),
    ).toBe('M0 0 L10 0 L20 0 L30 0')
    expect(
      out(
        joinEndpoints(
          edit('M0 0 L10 0 M10 0 L20 5'),
          { subpath: 0, index: 1 },
          { subpath: 1, index: 0 },
        ),
      ),
    ).toBe('M0 0 L10 0 L20 5')
  })

  it('simplify removes anchors of straight runs within the tolerance and keeps curves', () => {
    const path = edit('M0 0 L10 0.2 L20 0 L30 0 L30 10 C30 20 20 20 10 20 L10 10.1 L10 0.05')
    const refs = simplifiableAnchors(path, 0.5)
    expect(refs).toEqual([
      { subpath: 0, index: 1 },
      { subpath: 0, index: 2 },
      { subpath: 0, index: 6 },
    ])
    expect(simplifiableAnchors(path, 0.1)).toEqual([
      { subpath: 0, index: 2 },
      { subpath: 0, index: 6 },
    ])
  })

  it('offset grows a square by the distance with round corners and shrinks it', async () => {
    const clip = await loadClipper()
    const grown = offsetPathData('M0 0 L100 0 L100 100 L0 100 Z', 10, undefined, clip)!
    const points = grown.d.match(/-?\d+(\.\d+)?/g)!.map(Number)
    const xs = points.filter((_, i) => i % 2 === 0)
    expect(Math.min(...xs)).toBeCloseTo(-10, 0)
    expect(Math.max(...xs)).toBeCloseTo(110, 0)
    expect(grown.holes).toBe(false)
    const shrunk = offsetPathData('M0 0 L100 0 L100 100 L0 100 Z', -10, undefined, clip)!
    const inner = shrunk.d.match(/-?\d+(\.\d+)?/g)!.map(Number)
    expect(Math.min(...inner)).toBeCloseTo(10, 1)
    expect(Math.max(...inner)).toBeCloseTo(90, 1)
    expect(offsetPathData('M0 0 L10 0 L10 10 L0 10 Z', -20, undefined, clip)!.d).toBe('')
  })

  it('a bevel offset cuts the corners straight', async () => {
    const clip = await loadClipper()
    const bevelled = offsetPathData('M0 0 L100 0 L100 100 L0 100 Z', 10, undefined, clip, {
      join: 'bevel',
    })!
    const numbers = bevelled.d.match(/-?\d+(\.\d+)?/g)!.map(Number)
    const points = numbers.flatMap((_, i) => (i % 2 ? [] : [[numbers[i]!, numbers[i + 1]!]]))
    // a square grown with bevels has eight corners, one diagonal cut at each old corner
    expect(new Set(points.map((p) => p.join())).size).toBe(8)
    expect(points).toContainEqual([-10, 0])
    expect(points).toContainEqual([0, -10])
  })

  it('a miter offset keeps sharp corners within the miter limit and bevels sharper ones', async () => {
    const clip = await loadClipper()
    const square = 'M0 0 L100 0 L100 100 L0 100 Z'
    const mitred = offsetPathData(square, 10, undefined, clip, { join: 'miter' })!
    expect(mitred.d.replace(/\s+/g, ' ')).toMatch(/-10 -10/)
    expect(mitred.d).toMatch(/110 110/)
    // a square's corner miter is √2 times the distance: a limit of 1.2 bevels it
    const limited = offsetPathData(square, 10, undefined, clip, { join: 'miter', miterLimit: 1.2 })!
    expect(limited.d).not.toMatch(/-10 -10/)
    expect(limited.d).toMatch(/-10 0/)
    // shrinking with miters keeps the corners square too
    const shrunk = offsetPathData(square, -10, undefined, clip, { join: 'miter' })!
    expect(shrunk.d).toMatch(/10 10/)
    expect(shrunk.d).toMatch(/90 90/)
  })
})
