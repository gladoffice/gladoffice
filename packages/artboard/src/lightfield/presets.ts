// SPDX-License-Identifier: Apache-2.0
import type { FieldCamera, FieldLayer, LightField } from '../types-lightfield'
import { DEFAULT_COLORS, sanitizeField } from './params'

type Pair = [string, string]

export function colorsOf(field: LightField): Pair {
  const layer = field.layers[0]!
  const colors = layer.colors?.length ? layer.colors : DEFAULT_COLORS[layer.kind]
  return [colors[0]!, colors[1] ?? colors[0]!]
}

export function withColors(field: LightField, colors: Pair): LightField {
  return { ...field, layers: field.layers.map((layer) => ({ ...layer, colors: [...colors] })) }
}

/** Reveal the strands from their centre, or fade in dust and glows, on the same clock. */
function presetField(layers: FieldLayer[], bloom: number, camera?: FieldCamera): LightField {
  const keys: NonNullable<LightField['keys']> = {}
  for (const [i, layer] of layers.entries()) {
    const path = layer.kind === 'strands' ? 'reveal' : 'alpha'
    keys[`layers.${i}.${path}`] = [
      { at: 0, value: 0, ease: 'glide' },
      { at: 1100, value: layer[path] ?? 1 },
    ]
  }
  return withColors({ layers, bloom, ...(camera && { camera }), still: 1200, keys }, [
    '#f0a868',
    '#6c9cff',
  ])
}

export const FIELD_PRESETS = [
  {
    id: 'ribbons',
    label: 'Ribbons',
    field: presetField(
      [
        {
          kind: 'strands',
          form: 'ribbon',
          count: 38,
          points: 120,
          length: 1050,
          spread: 210,
          amp: 150,
          freq: 1.25,
          phaseSpread: 3.2,
          twist: 2.1,
          turn: 12,
          rx: 16,
          rz: 4,
          stagger: 0.03,
          width: 2,
          alpha: 0.55,
        },
      ],
      0.55,
    ),
  },
  {
    id: 'vortex',
    label: 'Vortex',
    field: presetField(
      [
        {
          kind: 'strands',
          form: 'vortex',
          count: 48,
          points: 150,
          radius: 650,
          depth: -700,
          twist: 1.55,
          turn: 22,
          width: 1.8,
          alpha: 0.6,
        },
      ],
      0.7,
    ),
  },
  {
    id: 'tunnel',
    label: 'Tunnel',
    field: presetField(
      [
        {
          kind: 'strands',
          form: 'tunnel',
          count: 48,
          points: 150,
          length: 1600,
          radius: 360,
          amp: 160,
          twist: 2.1,
          turn: 31.5,
          width: 2,
          alpha: 0.65,
        },
      ],
      0.8,
      { roll: -3 },
    ),
  },
  {
    id: 'orbit',
    label: 'Orbit',
    field: presetField(
      [
        {
          kind: 'strands',
          form: 'rings',
          count: 52,
          points: 128,
          radius: 400,
          spread: 0.56,
          tilt: 62,
          rx: 88,
          turn: 15,
          width: 1.6,
          alpha: 0.5,
        },
        { kind: 'glow', size: 45, alpha: 0.6 },
        {
          kind: 'dust',
          shape: 'shell',
          count: 950,
          radius: 410,
          spread: 0.25,
          size: 1.6,
          alpha: 0.35,
          turn: 8,
        },
      ],
      0.9,
      { y: 150, z: 1600, fov: 38 },
    ),
  },
  {
    id: 'dust',
    label: 'Dust',
    field: presetField(
      [
        {
          kind: 'dust',
          shape: 'shell',
          count: 2300,
          radius: 640,
          spread: 0.65,
          size: 2.2,
          alpha: 1,
          turn: 8,
          twinkle: 0.6,
        },
      ],
      0.65,
    ),
  },
] as const

type PresetId = (typeof FIELD_PRESETS)[number]['id']

export function applyPreset(field: LightField, id: PresetId): LightField {
  const preset = FIELD_PRESETS.find((p) => p.id === id)!
  const { seed, background, speed, exposure } = field
  return sanitizeField({
    ...withColors(preset.field, colorsOf(field)),
    seed,
    background,
    speed,
    exposure,
  })!
}

export function presetOf(field: LightField): PresetId | undefined {
  return FIELD_PRESETS.find(
    ({ field: preset }) =>
      preset.layers.length === field.layers.length &&
      preset.layers.every((layer, i) => {
        const other = field.layers[i]!
        return (
          layer.kind === other.kind &&
          (layer.kind !== 'strands' || layer.form === (other.form ?? 'ribbon'))
        )
      }),
  )?.id
}
