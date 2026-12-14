// SPDX-License-Identifier: Apache-2.0
// The built-in brush presets (docs/spec/image-editor.md, Brush options UI › The built-in
// presets; Brush engine › Presets): each names only the fields it changes, in the ops' units
// (BRUSH_FIELDS), so a preset is the op's own JSON. The paper is the picture's, never a
// preset's. The names are English here; batch 2a gives them their late-dictionary keys.
import type { PressureShape } from './curve'
import type { PaperId, TipId } from './media'

export interface BrushValues {
  size?: number
  opacity?: number
  flow?: number
  strength?: number
  hardness?: number
  tip?: {
    shape?: 'round' | 'flat' | 'bristle' | TipId
    roundness?: number
    angle?: number
    angleFollowsStroke?: boolean
  }
  dynamics?: {
    taperStart?: number
    taperEnd?: number
    sizeCurve?: PressureShape
    sizeMin?: number
    flowCurve?: PressureShape
    flowMin?: number
    scatter?: number
    sizeJitter?: number
    angleJitter?: number
  }
  texture?: { paper?: PaperId; grain?: number }
  ink?: { load?: number; depletion?: number }
  /** batch 3: a preset that names these needs it to look right, and paints without them until then */
  wet?: { wetness?: number; pickup?: number; edgeDarkening?: number; granulation?: number }
}

export const PRESET_GROUPS = ['basic', 'ink', 'oil', 'watercolour', 'dry', 'pens'] as const

export interface BrushPreset {
  id: string
  name: string
  group: (typeof PRESET_GROUPS)[number]
  values: BrushValues
}

/** a bristle tip turned across the stroke, its hairs leaving streaks along it */
const ACROSS = { angle: 90, angleFollowsStroke: true } as const

export const BRUSH_PRESETS: readonly BrushPreset[] = [
  { id: 'round', name: 'Round', group: 'basic', values: {} },
  { id: 'soft-round', name: 'Soft round', group: 'basic', values: { size: 40, hardness: 0 } },
  {
    id: 'airbrush',
    name: 'Airbrush',
    group: 'basic',
    values: {
      size: 80,
      hardness: 0,
      flow: 6,
      dynamics: { sizeCurve: 'off', flowCurve: 'linear', scatter: 2 },
    },
  },
  {
    id: 'xieyi',
    name: 'Xieyi brush',
    group: 'ink',
    values: {
      size: 36,
      tip: { shape: 'bristle-round', ...ACROSS },
      dynamics: {
        taperStart: 12,
        taperEnd: 40,
        sizeMin: 15,
        flowCurve: 'soft',
        flowMin: 70,
        angleJitter: 3,
      },
      texture: { grain: 15 },
      ink: { depletion: 35 },
      wet: { wetness: 40 },
    },
  },
  {
    id: 'gongbi-line',
    name: 'Gongbi line',
    group: 'ink',
    values: {
      size: 4,
      hardness: 85,
      dynamics: { taperStart: 10, taperEnd: 24, sizeMin: 30 },
      texture: { grain: 5 },
    },
  },
  {
    id: 'flying-white',
    name: 'Flying white',
    group: 'ink',
    values: {
      size: 40,
      tip: { shape: 'bristle-split', ...ACROSS },
      dynamics: { taperStart: 6, taperEnd: 20, sizeMin: 40 },
      texture: { grain: 20 },
      ink: { load: 85, depletion: 100 },
    },
  },
  {
    id: 'ink-wash',
    name: 'Ink wash',
    group: 'ink',
    values: {
      size: 90,
      flow: 30,
      tip: { shape: 'wash' },
      dynamics: { sizeCurve: 'off', sizeJitter: 15, angleJitter: 180 },
      texture: { grain: 15 },
      ink: { depletion: 10 },
      wet: { wetness: 60, pickup: 10 },
    },
  },
  {
    id: 'splashed-ink',
    name: 'Splashed ink',
    group: 'ink',
    values: {
      size: 160,
      flow: 90,
      tip: { shape: 'splash' },
      dynamics: { sizeCurve: 'soft', sizeMin: 30, sizeJitter: 50, angleJitter: 180, scatter: 30 },
      texture: { grain: 10 },
      wet: { wetness: 50 },
    },
  },
  {
    id: 'flat-oil',
    name: 'Flat oil',
    group: 'oil',
    values: {
      size: 30,
      tip: { shape: 'bristle-flat', ...ACROSS },
      dynamics: { sizeCurve: 'off', flowCurve: 'soft', flowMin: 60 },
      texture: { grain: 15 },
      ink: { depletion: 15 },
      wet: { pickup: 35 },
    },
  },
  {
    id: 'bristle-oil',
    name: 'Bristle oil',
    group: 'oil',
    values: {
      size: 24,
      tip: { shape: 'bristle-round', ...ACROSS },
      dynamics: { sizeMin: 50 },
      texture: { grain: 15 },
      ink: { depletion: 15 },
      wet: { pickup: 30 },
    },
  },
  {
    id: 'palette-knife',
    name: 'Palette knife',
    group: 'oil',
    values: {
      size: 40,
      tip: { shape: 'knife', ...ACROSS },
      dynamics: { sizeCurve: 'off' },
      texture: { grain: 30 },
      ink: { depletion: 30 },
      wet: { pickup: 50 },
    },
  },
  {
    id: 'round-wash',
    name: 'Round wash',
    group: 'watercolour',
    values: {
      size: 60,
      flow: 45,
      tip: { shape: 'wash' },
      dynamics: { sizeMin: 40, sizeJitter: 10, angleJitter: 180 },
      texture: { grain: 30 },
      ink: { depletion: 15 },
      wet: { wetness: 70, pickup: 15, edgeDarkening: 40, granulation: 30 },
    },
  },
  {
    id: 'flat-wash',
    name: 'Flat wash',
    group: 'watercolour',
    values: {
      size: 50,
      flow: 45,
      tip: { shape: 'flat', roundness: 30, ...ACROSS },
      hardness: 20,
      dynamics: { sizeCurve: 'off' },
      texture: { grain: 30 },
      ink: { depletion: 15 },
      wet: { wetness: 60, edgeDarkening: 40, granulation: 30 },
    },
  },
  {
    id: 'wet-on-wet',
    name: 'Wet on wet',
    group: 'watercolour',
    values: {
      size: 80,
      flow: 35,
      tip: { shape: 'wash' },
      dynamics: { sizeCurve: 'off', sizeJitter: 20, angleJitter: 180 },
      texture: { grain: 15 },
      wet: { wetness: 100, pickup: 40, edgeDarkening: 20 },
    },
  },
  {
    id: 'graphite-pencil',
    name: 'Graphite pencil',
    group: 'dry',
    values: {
      size: 3,
      hardness: 100,
      flow: 60,
      tip: { shape: 'pencil' },
      dynamics: {
        taperStart: 4,
        taperEnd: 6,
        sizeCurve: 'off',
        flowCurve: 'linear',
        flowMin: 25,
        angleJitter: 180,
      },
      texture: { grain: 60 },
    },
  },
  {
    id: 'charcoal',
    name: 'Charcoal',
    group: 'dry',
    values: {
      size: 20,
      flow: 60,
      tip: { shape: 'charcoal', ...ACROSS },
      dynamics: { sizeCurve: 'off', flowCurve: 'linear', flowMin: 25, angleJitter: 10, scatter: 5 },
      texture: { grain: 50 },
    },
  },
  {
    id: 'chalk',
    name: 'Chalk',
    group: 'dry',
    values: {
      size: 24,
      flow: 70,
      tip: { shape: 'chalk', ...ACROSS },
      dynamics: { sizeCurve: 'off', flowCurve: 'linear', flowMin: 30, angleJitter: 8 },
      texture: { grain: 60 },
    },
  },
  {
    id: 'soft-pastel',
    name: 'Soft pastel',
    group: 'dry',
    values: {
      size: 36,
      flow: 80,
      tip: { shape: 'chalk', roundness: 70, angle: 90, angleFollowsStroke: true },
      dynamics: { sizeCurve: 'off', flowCurve: 'soft', flowMin: 40, angleJitter: 15 },
      texture: { grain: 40 },
    },
  },
  {
    id: 'ink-pen',
    name: 'Ink pen',
    group: 'pens',
    values: { size: 3, hardness: 95, dynamics: { sizeMin: 60 } },
  },
  {
    id: 'calligraphy-pen',
    name: 'Calligraphy pen',
    group: 'pens',
    values: {
      size: 14,
      hardness: 95,
      tip: { shape: 'flat', roundness: 18, angle: 40 },
      dynamics: { taperStart: 2, taperEnd: 6, sizeMin: 70 },
      texture: { grain: 10 },
      ink: { depletion: 5 },
    },
  },
  {
    id: 'marker',
    name: 'Marker',
    group: 'pens',
    values: {
      size: 20,
      hardness: 90,
      tip: { shape: 'flat', roundness: 35, angle: 45 },
      dynamics: { sizeCurve: 'off' },
    },
  },
]
