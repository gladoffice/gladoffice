// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { fieldAt } from './params'
import { layerSeeds, placer, strandPoints } from './forms'
import type { FieldLayer } from '../types-lightfield'

const pointsOf = (layer: FieldLayer, i = 0, seconds = 0) => {
  const l = fieldAt({ layers: [layer] }, seconds * 1000).layers[0]!
  const sd = layerSeeds(l, 1, 0)
  const out = new Float32Array(l.points * 3)
  const along = new Float32Array(l.points)
  strandPoints(l, sd, i, l.count, seconds, out, along)
  const place = placer(l, seconds)
  for (let j = 0; j < l.points; j++) place(out, j * 3, sd.h[i]!)
  return { out, along, l }
}

describe('forms', () => {
  it('each form puts its strands where its formula says', () => {
    // a ribbon without waves or width lies on the x axis, `length` either side
    const r = pointsOf({ kind: 'strands', amp: 0, spread: 0, count: 3, points: 11 })
    for (let j = 0; j < 11; j++) {
      expect(r.out[j * 3 + 1]).toBeCloseTo(0)
      expect(r.out[j * 3 + 2]).toBeCloseTo(0)
    }
    expect(r.out[0]).toBeCloseTo(-1250)
    expect(r.out[30]).toBeCloseTo(1250)
    // a tunnel's strands lie on its radius round z
    const t = pointsOf(
      { kind: 'strands', form: 'tunnel', amp: 0, radius: 300, count: 8, points: 5 },
      3,
    )
    for (let j = 0; j < 5; j++)
      expect(Math.hypot(t.out[j * 3]!, t.out[j * 3 + 1]!)).toBeCloseTo(300, 3)
    // a vortex runs from its rim into its centre
    const v = pointsOf({ kind: 'strands', form: 'vortex', amp: 0, radius: 500, points: 9 })
    expect(Math.hypot(v.out[0]!, v.out[1]!)).toBeCloseTo(500, 3)
    expect(Math.hypot(v.out[24]!, v.out[25]!)).toBeCloseTo(0, 3)
    // a flat ring of radius 400 without spread faces the camera
    const g = pointsOf({
      kind: 'strands',
      form: 'rings',
      count: 1,
      radius: 400,
      spread: 0,
      points: 16,
    })
    for (let j = 0; j < 16; j++) {
      expect(Math.hypot(g.out[j * 3]!, g.out[j * 3 + 1]!)).toBeGreaterThan(390)
      expect(g.out[j * 3 + 2]).toBeCloseTo(0)
    }
  })

  it('gather draws a layer into its centre and reveal 0 is a point', () => {
    const g = pointsOf({ kind: 'strands', gather: 1, x: 10, y: 20, z: 30, points: 5 })
    for (let j = 0; j < 5; j++) expect([...g.out.slice(j * 3, j * 3 + 3)]).toEqual([10, 20, 30])
    const p = pointsOf({ kind: 'strands', reveal: 0, amp: 0, spread: 0, points: 5 })
    for (let j = 0; j < 15; j++) expect(p.out[j]).toBeCloseTo(0)
  })

  it('seeded choices are the same for the same seed and differ for another', () => {
    const l = fieldAt({ layers: [{ kind: 'dust', count: 50 }] }, 0).layers[0]!
    expect([...layerSeeds(l, 3, 0).pos]).toEqual([...layerSeeds({ ...l }, 3, 0).pos])
    expect([...layerSeeds(l, 4, 0).pos]).not.toEqual([...layerSeeds(l, 3, 0).pos])
  })
})
