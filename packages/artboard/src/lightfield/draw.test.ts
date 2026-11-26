// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { fnv1a } from '../animation/random'
import type { LightField } from '../types-lightfield'
import { draw, made } from './draw-recorder.test-support'
import { sanitizeField } from './params'

const FIELD: LightField = {
  seed: 9,
  layers: [
    { kind: 'strands', count: 12, points: 40 },
    { kind: 'strands', form: 'rings', count: 6, points: 32, tilt: 50 },
    { kind: 'dust', count: 80, shape: 'shell' },
    { kind: 'glow', size: 50 },
  ],
  keys: {
    'layers.0.amp': [
      { at: 0, value: 0 },
      { at: 1000, value: 300 },
    ],
  },
}

describe('drawField', () => {
  it('a field at speed 2 draws at ms exactly as speed 1 at twice the ms, trails included', () => {
    const field: LightField = {
      ...FIELD,
      layers: [...FIELD.layers, { kind: 'dust', count: 90, curl: 500, trail: 0.16, turn: 12 }],
    }
    const frame = (speed: number, ms: number) => {
      const calls = draw({ ...field, speed }, ms)
      expect(calls.some((call) => call.includes('.putImageData'))).toBe(true)
      return fnv1a(calls.join('\n'))
    }
    expect(frame(2, 400)).toBe(frame(1, 800))
    expect(frame(1, 400)).not.toBe(frame(1, 800))
  })

  it('the same moment draws the same frame', () => {
    const fixed = (ms: number) => fnv1a(draw(FIELD, ms).join('\n'))
    const a = fixed(700)
    expect(fixed(700)).toBe(a)
    expect(fixed(701)).not.toBe(a)
  })

  it('a light field draws with lighter and two bloom levels', () => {
    const log = draw({ ...FIELD, bloom: 1.5, flash: 0.5, background: '#000010' }, 500, 330, 190)
    expect(log.some((l) => /\.globalCompositeOperation=lighter/.test(l))).toBe(true)
    const blurs = log.filter((l) => /\.filter=blur\(/.test(l))
    expect(blurs).toHaveLength(2)
    // the sharp layer, then each level (bloom 1.5: the first level twice) back over the output
    expect(log.filter((l) => l.startsWith('out.drawImage')).length).toBe(1 + 2 + 2)
    expect(log).toContain('out.fillStyle=#000010')
    expect(log).toContain('out.fillStyle=rgba(255,248,236,0.500)')
  })

  it('ink never uses lighter, draws no bloom and caps its alpha', () => {
    const ink = sanitizeField({ ...FIELD, blend: 'ink', bloom: 2, exposure: 8 })!
    expect(ink.blend).toBe('ink')
    expect(sanitizeField({ ...FIELD, blend: 'add' })).not.toHaveProperty('blend')
    const log = draw({ ...ink, background: '#f3f0ea' }, 700)
    expect(log.some((l) => /globalCompositeOperation=lighter/.test(l))).toBe(false)
    expect(log.some((l) => /\.filter=blur\(/.test(l))).toBe(false)
    // the sharp layer only, over the paper
    expect(log.filter((l) => l.startsWith('out.drawImage')).length).toBe(1)
    const alphas = log.flatMap((l) => [...l.matchAll(/rgba\([\d.]+,[\d.]+,[\d.]+,([\d.]+)\)/g)])
    expect(alphas.length).toBeGreaterThan(10)
    for (const m of alphas) expect(Number(m[1])).toBeLessThanOrEqual(0.6)
  })

  it('bloom 0 adds no level and hidden layers draw nothing', () => {
    const log = draw({ layers: [{ kind: 'glow', hidden: true }], bloom: 0 }, 0)
    expect(log.some((l) => l.includes('createRadialGradient'))).toBe(false)
    expect(log.filter((l) => l.startsWith('out.drawImage')).length).toBe(1)
  })

  it('aperture 0 draws exactly as without depth of field', () => {
    const plain = draw(FIELD, 700)
    const before = made
    const off = draw({ ...FIELD, camera: { aperture: 0, focus: 300 } }, 700)
    expect(off).toEqual(plain)
    expect(made).toBe(before)
    // nothing keyed to 0 either
    expect(
      draw({ ...FIELD, keys: { ...FIELD.keys, 'camera.aperture': [{ at: 0, value: 0 }] } }, 700),
    ).toEqual(plain)
  })

  it('depth of field draws out-of-focus light on two smaller layers, each blurred once', () => {
    const near = {
      ...FIELD,
      camera: { aperture: 40, focus: 1400 },
      // in focus, behind it (soft) and in front (very soft)
      layers: [
        { kind: 'strands', count: 12, points: 40 },
        { kind: 'strands', count: 12, points: 40, z: -700 },
        { kind: 'strands', count: 12, points: 40, z: 900 },
        { kind: 'dust', count: 80, shape: 'shell', radius: 900, size: 6 },
      ],
    } satisfies LightField
    // the first frame pre-draws the bokeh sprites (64 px round gradients), kept for later frames
    const first = draw(near, 700, 320, 180)
    expect(
      first.filter((l) => l.includes('.createRadialGradient 32.00,32.00,0.00,')).length,
    ).toBeGreaterThan(0)
    const log = draw(near, 700, 320, 180)
    // the smaller layers, drawn on at 1/2 and 1/4
    expect(
      log.filter((l) => l.endsWith('.setTransform 0.50,0.00,0.00,0.50,0.00,0.00')),
    ).toHaveLength(1)
    expect(
      log.filter((l) => l.endsWith('.setTransform 0.25,0.00,0.00,0.25,0.00,0.00')),
    ).toHaveLength(1)
    // two bloom levels and one blur for each smaller layer
    expect(log.filter((l) => /\.filter=blur\(/.test(l))).toHaveLength(4)
    // strokes on all three classes
    const strokers = new Set(log.filter((l) => l.endsWith('.stroke ')).map((l) => l.split('.')[0]))
    expect(strokers.size).toBe(3)
    // the same moment draws the same frame
    expect(fnv1a(draw(near, 700, 320, 180).join('\n'))).toBe(fnv1a(log.join('\n')))
  })
})
