// SPDX-License-Identifier: Apache-2.0
// Sampled targets and the converge (docs/spec/video.md, 14, Sampled targets).
import { describe, expect, it } from 'vitest'
import type { LightField } from '../types-lightfield'
import { fieldAt, rangeOfPath, sanitizeField } from './params'
import { speckPlaces } from './specks'
import {
  convergePoint,
  jitteredSamples,
  sampleKey,
  sanitizeTarget,
  speckConverge,
  type FieldSamples,
} from './targets'

/** a w × h RGBA mask whose pixels inside `inside` are opaque */
function mask(w: number, h: number, inside: (x: number, y: number) => boolean) {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (inside(x, y)) px[(y * w + x) * 4 + 3] = 255
  return px
}

describe('sampled targets', () => {
  it('a target is sampled on a jittered grid into exactly n points sorted by x', () => {
    // two bars: the left one twice as tall
    const inBars = (x: number, y: number) => (x >= 10 && x < 30) || (x >= 60 && x < 80 && y < 50)
    const m = mask(100, 100, inBars)
    for (const n of [50, 700, 5000]) {
      const pts = jitteredSamples(m, 100, 100, n, 7)!
      expect(pts).toHaveLength(n * 2)
      for (let i = 0; i < n; i++) {
        expect(inBars(Math.floor(pts[i * 2]!), Math.floor(pts[i * 2 + 1]!)) || n > 3000).toBe(true)
        if (i) expect(pts[i * 2]!).toBeGreaterThanOrEqual(pts[i * 2 - 2]!)
      }
    }
    const pts = jitteredSamples(m, 100, 100, 900, 7)!
    // spread by area: the left bar holds about two thirds
    let left = 0
    for (let i = 0; i < 900; i++) if (pts[i * 2]! < 45) left++
    expect(left / 900).toBeGreaterThan(0.6)
    expect(left / 900).toBeLessThan(0.73)
    // seeded: the same seed the same points, another seed others
    expect(jitteredSamples(m, 100, 100, 900, 7)).toEqual(pts)
    expect(jitteredSamples(m, 100, 100, 900, 8)).not.toEqual(pts)
    expect(
      jitteredSamples(
        mask(10, 10, () => false),
        10,
        10,
        9,
        1,
      ),
    ).toBeNull()
  })

  it('a target is a text or a picture data URL, never a web address', () => {
    expect(sanitizeTarget({ text: 'HALCYON', weight: 640, size: 9000, font: 'Lato' })).toEqual({
      text: 'HALCYON',
      weight: 600,
      size: 2000,
      font: 'Lato',
    })
    expect(sanitizeTarget({ picture: 'https://example.com/a.png' })).toBeNull()
    expect(sanitizeTarget({ picture: 'data:image/svg+xml;base64,PHN2Zz4=' })).toEqual({
      picture: 'data:image/svg+xml;base64,PHN2Zz4=',
    })
    expect(sanitizeTarget({ text: 'A', font: 'x"); url(evil' })).toEqual({ text: 'A' })
    const field = sanitizeField({
      layers: [
        { kind: 'dust', from: { text: 'OLD' }, to: { picture: 'http://x/y.png' } },
        { kind: 'strands', to: { text: 'NO' } },
      ],
    })!
    expect(field.layers[0]).toEqual({ kind: 'dust', from: { text: 'OLD' } })
    expect(field.layers[1]).toEqual({ kind: 'strands' })
    // the flow's shape is worked out once: never keyed
    expect(rangeOfPath(field, 'layers.0.converge')).not.toBeNull()
    expect(rangeOfPath(field, 'layers.0.curl')).toBeNull()
    expect(rangeOfPath(field, 'layers.0.octaves')).toBeNull()
  })

  it('converge brings each speck onto its target left to right on a closing spiral', () => {
    // stagger 0.5: at converge 0.5 the leftmost target is reached, the rightmost not begun
    expect(speckConverge(0.5, 0.5, 0, 0.5)).toBe(1)
    expect(speckConverge(0.5, 0.5, 1, 0.5)).toBe(0)
    expect(speckConverge(0.5, 0, 1, 0.5)).toBe(0.5)
    const p = new Float32Array([100, 0, 50])
    convergePoint(p, 0, 0, 0, 0, 0, 2)
    expect([...p]).toEqual([100, 0, 50])
    convergePoint(p, 0, 0, 0, 0, 0.5, Math.PI)
    // half way in, turned a quarter
    expect(p[0]!).toBeCloseTo(0, 3)
    expect(p[1]!).toBeCloseTo(50, 3)
    expect(p[2]!).toBeCloseTo(25, 3)
    convergePoint(p, 0, 7, 8, 9, 1, 3)
    expect([...p]).toEqual([7, 8, 9])
  })

  it("a dust layer's specks lie on their samples of from and converge onto those of to", () => {
    const from = { text: 'OLD' }
    const to = { text: 'NEW' }
    const n = 4
    const samples: FieldSamples = {
      [sampleKey(from, n)]: new Float32Array([-30, 0, -10, 5, 10, 0, 30, -5]),
      [sampleKey(to, n)]: new Float32Array([-300, 1, -100, 2, 100, 3, 300, 4]),
    }
    const field: LightField = {
      layers: [{ kind: 'dust', count: n, from, to, x: 5, y: 7, converge: 0 }],
    }
    const at = (converge: number) =>
      speckPlaces(fieldAt({ ...field, layers: [{ ...field.layers[0]!, converge }] }, 0), 0, samples)
    const rest = at(0)
    expect([...rest.pos].filter((_, i) => i % 3 !== 2)).toEqual([-25, 7, -5, 12, 15, 7, 35, 2])
    // each speck's colour by its target, left to right
    expect([...rest.across].map((v) => +v.toFixed(6))).toEqual([0, 0.333333, 0.666667, 1])
    const done = at(1)
    expect([...done.pos]).toEqual([-295, 8, 0, -95, 9, 0, 105, 10, 0, 305, 11, 0])
    // without samples the specks keep their shape
    expect(speckPlaces(fieldAt(field, 0), 0).across.every((v) => v === -1)).toBe(true)
  })
})
