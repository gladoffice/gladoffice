// SPDX-License-Identifier: MIT
// Pieces of one path (docs/spec/svg-asset-library.md, 13): the repair of joined shapes.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { flatten } from '@gladoffice/artboard/utils/drawnPath'
import { applyWinding, windingFixes, windingProblems } from '../tools/fix-winding'

/** the nonzero winding number of a point under a path */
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

// the chemist's hair in video-acids-bases-ph-scale-g35214 as the generator joined it: a
// strand, the hair, and the bun (counter-clockwise) that overlaps the hair (clockwise)
const HAIR =
  'M87.302 60.743Q93.249 54.932 100 59.583Q97.511 67.716 93.249 67.716Z M20.337 94.188Q5.954 49.238 22.916 22.647Q39.877 -3.953 63.582 0.688Q85.61 -1.632 99.196 31.822Q77.972 37.624 63.582 23.808Q61.01 49.238 43.252 63.064L43.252 100Z M0 51.45C0 65.503 8.353 76.891 18.653 76.891C28.945 76.891 37.298 65.503 37.298 51.45C37.298 37.398 28.945 26.01 18.653 26.01C8.353 26.01 0 37.398 0 51.45Z'

const template = {
  pages: [
    {
      elements: [
        {
          type: 'group',
          assetId: 'people-chemist-flat-cut',
          children: [
            { id: 'ch56', type: 'shape', path: HAIR, fill: '#433e39' },
            { id: 'line', type: 'shape', path: HAIR, fill: 'transparent', stroke: '#000' },
          ],
        },
      ],
    },
  ],
}

describe('fix-winding', () => {
  it("the chemist's hair fills where the bun overlaps it", () => {
    // a point in both the hair and the bun
    expect(winding(HAIR, 28, 50)).toBe(0)
    const fixes = windingFixes(template)
    expect(fixes.map((f) => [f.id, f.asset])).toEqual([['ch56', 'people-chemist-flat-cut']])
    const fixed = fixes[0]!.fixed
    expect(winding(fixed, 28, 50)).not.toBe(0)
    // the bun outside the hair and the hair outside the bun stay filled
    expect(winding(fixed, 5, 51)).not.toBe(0)
    expect(winding(fixed, 60, 15)).not.toBe(0)
    const text = JSON.stringify(template, null, 2)
    expect(JSON.parse(applyWinding(text, fixes)).pages[0].elements[0].children[0].path).toBe(fixed)
    expect(windingFixes(JSON.parse(applyWinding(text, fixes)))).toEqual([])
  })

  it('the validator rejects a shape whose joined pieces cancel, naming the shape and the fix', () => {
    const t = { id: 'video-x', ...template }
    expect(windingProblems(t)).toEqual([
      'shape ch56 (people-chemist-flat-cut): pieces of its path run opposite ways and leave a hole where they overlap; run `bun tools/fix-winding.ts --write video-x`',
    ])
    expect(windingProblems(JSON.parse(applyWinding(JSON.stringify(t), windingFixes(t))))).toEqual(
      [],
    )
  })

  it('a delivery import repairs the joined shapes before it validates', () => {
    // tools/import-delivery.mjs: the winding step runs fix-winding --write on the new and
    // relaid templates, between the element ids and the validator
    const src = readFileSync(new URL('../tools/import-delivery.mjs', import.meta.url), 'utf8')
    const order = [...src.matchAll(/^ {2}\['(\w+)', /gm)].map((m) => m[1])
    expect(order.indexOf('winding')).toBeGreaterThan(order.indexOf('ids'))
    expect(order.indexOf('winding')).toBeLessThan(order.indexOf('validate'))
    expect(src).toMatch(/'tools\/fix-winding\.ts', '--write'/)
  })
})
