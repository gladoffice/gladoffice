// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { fieldAt, keyValue, MAX_POINTS, MAX_SPECKS, rangeOfPath, sanitizeField } from './params'

describe('sanitizeField', () => {
  it("a file's light field is clamped, capped and its keys kept to known paths", () => {
    const f = sanitizeField({
      seed: -5.4,
      background: 'url(x)',
      bloom: 99,
      camera: { z: 'far', fov: 1 },
      script: 'alert(1)',
      layers: [
        {
          kind: 'strands',
          form: 'nope',
          count: 9000,
          points: 600,
          alpha: -3,
          colors: ['#FFAA00', 'red'],
        },
        { kind: 'dust', count: 999_999, width: 3 },
        { kind: 'mesh' },
      ],
      keys: {
        'camera.z': [
          { at: 500, value: 9e9 },
          { at: -10, value: 3, ease: 'bogus' },
        ],
        'layers.0.count': [{ at: 0, value: 3 }],
        'layers.1.width': [{ at: 0, value: 3 }],
        'layers.9.amp': [{ at: 0, value: 3 }],
        eval: [{ at: 0, value: 1 }],
        bloom: [{ at: 0, value: 1, ease: 'settle' }],
      },
    })!
    expect(f).not.toHaveProperty('script')
    expect(f).not.toHaveProperty('background')
    expect(f.seed).toBe(5)
    expect(f.bloom).toBe(4)
    expect(f.camera).toEqual({ fov: 5 })
    expect(f.layers).toHaveLength(2)
    const [s, d] = f.layers
    expect(s!.form).toBeUndefined()
    expect(s!.alpha).toBe(0)
    expect(s!.colors).toEqual(['#ffaa00'])
    expect(s!.count! * s!.points!).toBeLessThanOrEqual(MAX_POINTS)
    expect(d!.count).toBeLessThanOrEqual(MAX_SPECKS)
    expect(d).not.toHaveProperty('width')
    expect(Object.keys(f.keys!).sort()).toEqual(['bloom', 'camera.z'])
    expect(f.keys!['camera.z']).toEqual([
      { at: 0, value: 3 },
      { at: 500, value: 100_000 },
    ])
  })

  it('a field with no layer it can draw is null', () => {
    expect(sanitizeField({ layers: [{ kind: 'mesh' }] })).toBeNull()
    expect(sanitizeField('x')).toBeNull()
  })

  it('names the ranges of keyable paths only', () => {
    const field = { layers: [{ kind: 'strands' as const }, { kind: 'glow' as const }] }
    expect(rangeOfPath(field, 'camera.fov')).toEqual([5, 150, 42])
    expect(rangeOfPath(field, 'layers.0.amp')).not.toBeNull()
    expect(rangeOfPath(field, 'layers.1.amp')).toBeNull()
    expect(rangeOfPath(field, 'layers.0.points')).toBeNull()
    expect(rangeOfPath(field, 'seed')).toBeNull()
  })
})

describe('keys', () => {
  it("speed multiplies the field's clock, clamps to 0.25 to 4 and defaults to 1", () => {
    for (const [speed, expected] of [
      [undefined, 1],
      [-2, 0.25],
      [1.5, 1.5],
      [8, 4],
    ] as const) {
      const field = sanitizeField({
        speed,
        layers: [{ kind: 'dust' }],
        keys: {
          exposure: [
            { at: 0, value: 0 },
            { at: 1000, value: 1 },
          ],
          speed: [{ at: 0, value: 1 }],
        },
      })!
      const at = fieldAt(field, 200)
      expect(at.seconds).toBeCloseTo(0.2 * expected)
      expect(at.exposure).toBeCloseTo(at.seconds)
      expect(field.speed).toBe(speed === undefined ? undefined : expected)
      expect(field.keys).not.toHaveProperty('speed')
    }
  })

  it('a keyframed number eases between its keys and holds outside them', () => {
    const keys = [
      { at: 1000, value: 0 },
      { at: 2000, value: 100, ease: 'ease-in' },
      { at: 3000, value: 0 },
    ]
    expect(keyValue(keys, 0)).toBe(0)
    expect(keyValue(keys, 1500)).toBeCloseTo(50)
    // ease-in starts slow
    expect(keyValue(keys, 2250)).toBeGreaterThan(80)
    expect(keyValue(keys, 9000)).toBe(0)
  })

  it('fieldAt fills defaults and applies keys by path', () => {
    const f = fieldAt(
      {
        layers: [{ kind: 'strands', form: 'rings' }],
        keys: {
          'camera.z': [
            { at: 0, value: 0 },
            { at: 1000, value: 1000 },
          ],
          'layers.0.radius': [{ at: 0, value: 7 }],
        },
      },
      500,
    )
    expect(f.camera.z).toBeCloseTo(500)
    expect(f.camera.fov).toBe(42)
    expect(f.layers[0]!.radius).toBe(7)
    expect(f.layers[0]!.count).toBe(120)
    expect(f.seconds).toBe(0.5)
  })

  it('the camera focus and aperture key, clamp and default to all sharp', () => {
    const f = sanitizeField({
      layers: [{ kind: 'dust' }],
      camera: { aperture: 900, focus: -5 },
      keys: {
        'camera.focus': [
          { at: 0, value: 500 },
          { at: 1000, value: 1500 },
        ],
      },
    })!
    expect(f.camera).toEqual({ aperture: 200, focus: 1 })
    expect(fieldAt(f, 500).camera.focus).toBe(1000)
    const plain = fieldAt({ layers: [{ kind: 'dust' }] }, 0).camera
    expect([plain.aperture, plain.focus]).toEqual([0, 1400])
  })
})
