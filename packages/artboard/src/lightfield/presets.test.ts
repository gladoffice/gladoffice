// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import type { LightField } from '../types-lightfield'
import { draw } from './draw-recorder.test-support'
import { createLightField } from './insert'
import { fieldAt, sanitizeField } from './params'
import { applyPreset, colorsOf, FIELD_PRESETS, presetOf, withColors } from './presets'

it('every preset is a safe field within the cost caps and draws at its still moment', () => {
  expect(FIELD_PRESETS.map((p) => p.id)).toEqual(['ribbons', 'vortex', 'tunnel', 'orbit', 'dust'])
  for (const { field, id } of FIELD_PRESETS) {
    expect(sanitizeField(field)).toEqual(field)
    expect(presetOf(field)).toBe(id)
    const layers = fieldAt(field, field.still!).layers
    expect(
      layers.reduce((n, l) => n + (l.kind === 'strands' ? l.count * l.points : 0), 0),
    ).toBeLessThanOrEqual(9000)
    expect(layers.reduce((n, l) => n + (l.kind === 'dust' ? l.count : 0), 0)).toBeLessThanOrEqual(
      3000,
    )
    const reveal = Object.values(field.keys!)[0]!
    expect(reveal[0]).toMatchObject({ value: 0, ease: 'glide' })
    expect(reveal.at(-1)!.at).toBeLessThanOrEqual(field.still!)
    expect(
      draw(field, field.still!).some(
        (call) => /\.stroke |\.fillRect /.test(call) && !call.startsWith('out.'),
      ),
    ).toBe(true)
  }
  const { field } = createLightField({ width: 720, height: 480 })
  expect(presetOf(field)).toBe('ribbons')
  expect(colorsOf(field)).toEqual(['#f0a868', '#6c9cff'])
  expect(presetOf({ layers: [{ kind: 'strands', form: 'grid' }] })).toBeUndefined()
  expect(presetOf({ layers: [{ kind: 'strands' }] })).toBe('ribbons')
})

it('a preset keeps the seed, brightness, speed and the two colours', () => {
  const field: LightField = {
    seed: 42,
    background: '#123456',
    speed: 2,
    exposure: 0.7,
    camera: { fov: 8 },
    blend: 'ink',
    bloom: 4,
    still: 0,
    keys: { flash: [{ at: 0, value: 1 }] },
    layers: [{ kind: 'dust', colors: ['#112233', '#445566', '#778899'] }],
  }
  for (const preset of FIELD_PRESETS) {
    const applied = applyPreset(field, preset.id)
    expect(applied).toEqual({
      ...withColors(preset.field, ['#112233', '#445566']),
      seed: 42,
      background: '#123456',
      speed: 2,
      exposure: 0.7,
    })
    expect(presetOf(applied)).toBe(preset.id)
  }
})

it('colours are read from the first layer and written to every layer', () => {
  const field: LightField = {
    layers: [{ kind: 'dust', colors: ['#112233'] }, { kind: 'glow' }, { kind: 'strands' }],
  }
  expect(colorsOf(field)).toEqual(['#112233', '#112233'])
  expect(colorsOf({ layers: [{ kind: 'strands' }] })).toEqual(['#30d6ff', '#6260ff'])
  expect(colorsOf({ layers: [{ kind: 'glow' }] })).toEqual(['#ffffff', '#ffffff'])
  const changed = withColors(field, ['#123456', '#fedcba'])
  expect(changed.layers.map((l) => l.colors)).toEqual(Array(3).fill(['#123456', '#fedcba']))
  expect(colorsOf(changed)).toEqual(['#123456', '#fedcba'])
  expect(field.layers[0]!.colors).toEqual(['#112233'])
})
