// SPDX-License-Identifier: Apache-2.0
// PowerPoint's animation presets (presetClass and presetID, docs/spec/pptx-mapping.md,
// Animation presets): the name PowerPoint shows and the effect GladOffice plays.
import type { AnimationEffect } from '@gladoffice/artboard/model'

export type PresetClass = 'entr' | 'emph' | 'exit' | 'path'

/** an effect GladOffice plays as PowerPoint does (`exact`) or its nearest one */
interface Preset {
  name: string
  effect: AnimationEffect
  exact?: true
  params?: Record<string, string | number | boolean>
  /** how its presetSubtype is read (`subtyped`) */
  sides?: 'fly' | 'fly-out' | 'from' | 'to' | 'axis' | 'diagonal' | 'iris' | 'spokes' | 'split'
}

const P = (name: string, effect: AnimationEffect, more: Partial<Preset> = {}): Preset => ({
  name,
  effect,
  ...more,
})
const X = { exact: true } as const

// ECMA-376 Part 1, 19.5 (cTn presetID, presetClass, presetSubtype) leaves the ids to the
// application: these are PowerPoint's, cross-checked with LibreOffice's preset table
// (oox/source/ppt/commontimenodecontext.cxx); sources in the spec section
const ENTRANCE: Record<number, Preset> = {
  1: P('Appear', 'fade', X),
  2: P('Fly In', 'fly-up', X),
  3: P('Blinds', 'blinds', { sides: 'axis' }),
  4: P('Box', 'iris', { exact: true, params: { shape: 'rectangle' }, sides: 'iris' }),
  5: P('Checkerboard', 'pixel-resolve'),
  6: P('Circle', 'iris', { exact: true, sides: 'iris' }),
  7: P('Crawl In', 'fly-up', { sides: 'fly' }),
  8: P('Diamond', 'iris', { exact: true, params: { shape: 'diamond' }, sides: 'iris' }),
  9: P('Dissolve In', 'pixel-resolve'),
  10: P('Fade', 'fade', X),
  11: P('Flash Once', 'fade'),
  12: P('Peek In', 'wipe', { params: { from: 'bottom' }, sides: 'from' }),
  13: P('Plus', 'iris', { exact: true, params: { shape: 'cross' }, sides: 'iris' }),
  14: P('Random Bars', 'blinds', { sides: 'axis' }),
  15: P('Spiral In', 'zoom'),
  16: P('Split', 'barn-door', { exact: true, sides: 'split' }),
  17: P('Stretch', 'zoom'),
  18: P('Strips', 'diagonal-wipe', { sides: 'diagonal' }),
  19: P('Swivel', 'card-flip'),
  20: P('Wedge', 'iris'),
  21: P('Wheel', 'wheel', { exact: true, sides: 'spokes' }),
  22: P('Wipe', 'wipe', X),
  23: P('Basic Zoom', 'zoom', X),
  24: P('Random Effects', 'fade'),
  25: P('Boomerang', 'fly-left'),
  26: P('Bounce', 'fade'),
  27: P('Color Typewriter', 'fade'),
  28: P('Credits', 'fly-up'),
  29: P('Ease In', 'zoom'),
  30: P('Float', 'fade'),
  31: P('Grow & Turn', 'zoom'),
  34: P('Lightspeed', 'fly-left'),
  35: P('Pinwheel', 'zoom'),
  37: P('Rise Up', 'rise'),
  38: P('Falling In', 'drop'),
  39: P('Thread', 'wipe', { params: { from: 'left' } }),
  40: P('Unfold', 'wipe', { params: { from: 'left' } }),
  41: P('Whip', 'fly-left'),
  42: P('Float In', 'rise'),
  43: P('Center Revolve', 'zoom'),
  45: P('Fade & Swivel', 'card-flip'),
  47: P('Descend', 'drop'),
  48: P('Sling', 'fly-left'),
  49: P('Spin In', 'zoom'),
  50: P('Compress', 'zoom'),
  51: P('Magnify', 'zoom'),
  52: P('Curve Up', 'rise'),
  53: P('Zoom', 'zoom'),
  54: P('Glide', 'fly-left'),
  55: P('Expand', 'zoom'),
  56: P('Flip', 'card-flip'),
  58: P('Fold', 'wipe', { params: { from: 'top' } }),
}

const EMPHASIS: Record<number, Preset> = {
  1: P('Fill Color', 'pulse'),
  2: P('Change Font', 'pulse'),
  3: P('Font Color', 'pulse'),
  4: P('Font Size', 'grow'),
  5: P('Font Style', 'pulse'),
  6: P('Grow/Shrink', 'grow', X),
  7: P('Line Color', 'pulse'),
  8: P('Spin', 'spin', X),
  9: P('Transparency', 'pulse'),
  10: P('Bold Flash', 'pulse'),
  14: P('Blast', 'grow'),
  15: P('Bold Reveal', 'pulse'),
  16: P('Brush on Color', 'pulse'),
  18: P('Brush on Underline', 'pulse'),
  19: P('Color Blend', 'pulse'),
  20: P('Color Wave', 'pulse'),
  21: P('Complementary Color', 'pulse'),
  22: P('Complementary Color 2', 'pulse'),
  23: P('Contrasting Color', 'pulse'),
  24: P('Darken', 'pulse'),
  25: P('Desaturate', 'pulse'),
  26: P('Pulse', 'pulse', X),
  27: P('Flicker', 'pulse'),
  28: P('Grow with Color', 'grow'),
  30: P('Lighten', 'glow-up'),
  31: P('Style Emphasis', 'pulse'),
  32: P('Teeter', 'teeter', X),
  33: P('Vertical Highlight', 'pulse'),
  34: P('Wave', 'wiggle'),
  35: P('Blink', 'pulse'),
  36: P('Shimmer', 'shake'),
}

const EXIT: Record<number, Preset> = {
  1: P('Disappear', 'disappear', X),
  2: P('Fly Out', 'fly-out-down', X),
  3: P('Blinds', 'wipe-out'),
  4: P('Box', 'zoom-out'),
  5: P('Checkerboard', 'fade-out'),
  6: P('Circle', 'zoom-out'),
  7: P('Crawl Out', 'fly-out-down', { sides: 'fly-out' }),
  8: P('Diamond', 'zoom-out'),
  9: P('Dissolve Out', 'fade-out'),
  10: P('Fade', 'fade-out', X),
  11: P('Flash Once', 'fade-out'),
  12: P('Peek Out', 'wipe-out', { params: { to: 'bottom' }, sides: 'to' }),
  13: P('Plus', 'zoom-out'),
  14: P('Random Bars', 'fade-out'),
  15: P('Spiral Out', 'shrink-turn'),
  16: P('Split', 'wipe-out'),
  17: P('Collapse', 'zoom-out'),
  18: P('Strips', 'wipe-out'),
  19: P('Swivel', 'shrink-turn'),
  20: P('Wedge', 'zoom-out'),
  21: P('Wheel', 'zoom-out'),
  22: P('Wipe', 'wipe-out', X),
  23: P('Basic Zoom', 'zoom-out', X),
  24: P('Random Effects', 'fade-out'),
  25: P('Boomerang', 'fly-out-right'),
  26: P('Bounce', 'fly-out-down'),
  27: P('Color Typewriter', 'fade-out'),
  28: P('Credits', 'fly-out-up'),
  29: P('Ease Out', 'zoom-out'),
  30: P('Float', 'shrink-turn'),
  31: P('Shrink & Turn', 'shrink-turn'),
  34: P('Lightspeed', 'fly-out-right'),
  35: P('Pinwheel', 'shrink-turn'),
  37: P('Sink Down', 'fly-out-down'),
  38: P('Swish', 'fly-out-right'),
  39: P('Thread', 'wipe-out'),
  40: P('Unfold', 'wipe-out'),
  41: P('Whip', 'fly-out-right'),
  42: P('Float Out', 'fly-out-up'),
  43: P('Center Revolve', 'shrink-turn'),
  45: P('Fade & Swivel', 'shrink-turn'),
  47: P('Ascend', 'fly-out-up'),
  48: P('Sling', 'fly-out-left'),
  49: P('Spin Out', 'shrink-turn'),
  50: P('Stretchy', 'zoom-out'),
  51: P('Magnify', 'zoom-out'),
  52: P('Curve Down', 'fly-out-down'),
  53: P('Zoom', 'zoom-out'),
  54: P('Glide', 'fly-out-left'),
  55: P('Contract', 'zoom-out'),
  56: P('Flip', 'shrink-turn'),
  58: P('Fold', 'wipe-out', { params: { to: 'top' } }),
}

// a preset motion path carries its own path data, which GladOffice plays as written
const PATHS: Record<number, string> = {
  0: 'Custom Path',
  1: 'Circle',
  2: 'Right Triangle',
  3: 'Diamond',
  4: 'Hexagon',
  5: '5 Point Star',
  6: 'Crescent Moon',
  7: 'Square',
  8: 'Trapezoid',
  9: 'Heart',
  10: 'Octagon',
  11: '6 Point Star',
  12: 'Football',
  13: 'Equal Triangle',
  14: 'Parallelogram',
  15: 'Pentagon',
  16: '4 Point Star',
  17: '8 Point Star',
  18: 'Teardrop',
  19: 'Pointy Star',
  20: 'Curved Square',
  21: 'Curved X',
  22: 'Vertical Figure 8',
  23: 'Curvy Star',
  24: 'Loop de Loop',
  25: 'Buzz Saw',
  26: 'Horizontal Figure 8',
  27: 'Peanut',
  28: 'Figure 8 Four',
  29: 'Neutron',
  30: 'Swoosh',
  31: 'Bean',
  32: 'Plus',
  33: 'Inverted Triangle',
  34: 'Inverted Square',
  35: 'Left',
  36: 'Turn Down Right',
  37: 'Arc Down',
  38: 'Zigzag',
  39: 'S Curve 2',
  40: 'Sine Wave',
  41: 'Bounce Left',
  42: 'Down',
  43: 'Turn Up',
  44: 'Arc Up',
  45: 'Heartbeat',
  46: 'Spiral Right',
  47: 'Wave',
  48: 'Curvy Left',
  49: 'Diagonal Down Right',
  50: 'Turn Down',
  51: 'Arc Left',
  52: 'Funnel',
  53: 'Spring',
  54: 'Bounce Right',
  55: 'Spiral Left',
  56: 'Diagonal Up Right',
  57: 'Turn Up Right',
  58: 'Arc Right',
  59: 'S Curve 1',
  60: 'Decaying Wave',
  61: 'Curvy Right',
  62: 'Stairs Down',
  63: 'Right',
  64: 'Up',
}

const TABLES: Record<PresetClass, Record<number, Preset>> = {
  entr: ENTRANCE,
  emph: EMPHASIS,
  exit: EXIT,
  path: Object.fromEntries(Object.entries(PATHS).map(([id, name]) => [id, P(name, 'path', X)])),
}

/** the preset with this class and id, or undefined when PowerPoint has no such preset */
export function presetOf(cls: string, id: number): Preset | undefined {
  return (TABLES as Record<string, Record<number, Preset>>)[cls]?.[id]
}

// PowerPoint's subtype bits name sides as Fly In's do: 1 top, 2 right, 4 bottom, 8 left
// (pptx-engine FLY_SUB); Blinds and Random Bars use 5 horizontal and 10 vertical
// (LibreOffice's convert_subtype list)
const SIDE: Record<number, string> = { 1: 'top', 2: 'right', 4: 'bottom', 8: 'left' }
const FLY_IN: Record<string, AnimationEffect> = {
  top: 'fly-down',
  bottom: 'fly-up',
  left: 'fly-left',
  right: 'fly-right',
}
const FLY_OUT: Record<string, AnimationEffect> = {
  top: 'fly-out-up',
  bottom: 'fly-out-down',
  left: 'fly-out-left',
  right: 'fly-out-right',
}

/** the preset as played with its subtype: its side or axis where the subtype names one */
export function subtyped(preset: Preset, sub: number): Preset {
  const side = SIDE[sub]
  switch (preset.sides) {
    case 'fly':
      return side ? { ...preset, effect: FLY_IN[side]! } : preset
    case 'fly-out':
      return side ? { ...preset, effect: FLY_OUT[side]! } : preset
    case 'from':
      return side ? { ...preset, params: { from: side } } : preset
    case 'to':
      return side ? { ...preset, params: { to: side } } : preset
    case 'axis':
      return sub === 10 ? { ...preset, params: { axis: 'vertical' } } : preset
    case 'diagonal': {
      // a corner (top or bottom with left or right): the side it sweeps from
      const from = sub & 2 ? 'right' : sub & 8 ? 'left' : undefined
      return from ? { ...preset, params: { from } } : preset
    }
    case 'split':
      return { ...preset, params: splitParams(sub) }
    case 'spokes':
      // Wheel's subtype is its number of spokes
      return WHEEL_SPOKES.includes(sub) && sub !== 1
        ? { ...preset, params: { spokes: sub } }
        : preset
    case 'iris':
      // closing in (16) plays as opening out
      return sub === 16 ? { ...preset, exact: undefined } : preset
    default:
      return preset
  }
}

/** every preset, for the coverage test and the spec's table */
export function allPresets(): { cls: PresetClass; id: number; preset: Preset }[] {
  return (Object.keys(TABLES) as PresetClass[]).flatMap((cls) =>
    Object.entries(TABLES[cls]).map(([id, preset]) => ({ cls, id: Number(id), preset })),
  )
}

/** an imported effect's preset as the model keeps it (`ElementAnimation.pptxPreset`) */
export const presetKey = (cls: string, id: number, sub: number) => `${cls}:${id}:${sub}`

const BIT: Record<string, number> = { top: 1, right: 2, bottom: 4, left: 8 }
const sideOf = (table: Record<string, string>, effect: string) =>
  Object.keys(table).find((side) => table[side] === effect)

/** the subtype for the side or axis the effect has now (`subtyped` the other way round) */
function subtypeNow(
  preset: Preset,
  sub: number,
  effect: string,
  params: Record<string, unknown> | undefined,
): number {
  const was = subtyped(preset, sub)
  const same = (key: string) => (params?.[key] ?? preset.params?.[key]) === was.params?.[key]
  const param = (key: string) => String(params?.[key] ?? preset.params?.[key] ?? '')
  switch (preset.sides) {
    case 'fly':
      return effect === was.effect ? sub : (BIT[sideOf(FLY_IN, effect) ?? ''] ?? sub)
    case 'fly-out':
      return effect === was.effect ? sub : (BIT[sideOf(FLY_OUT, effect) ?? ''] ?? sub)
    case 'from':
    case 'to': {
      const key = preset.sides
      return same(key) ? sub : (BIT[param(key)] ?? sub)
    }
    case 'axis':
      return same('axis') ? sub : param('axis') === 'vertical' ? 10 : 5
    case 'diagonal':
      // the corner keeps its top or bottom; the side it sweeps from is the user's
      return same('from') ? sub : (sub & 5 || 4) | (param('from') === 'right' ? 2 : 8)
    default:
      return sub
  }
}

/**
 * a kept preset's ids, when the effect is still the one the preset plays as; a changed side
 * or axis is written as the subtype that names it
 */
export function keptPreset(
  key: string | undefined,
  effect: string,
  params?: Record<string, unknown>,
): { cls: PresetClass; id: number; sub: number } | null {
  const m = key && /^(entr|emph|exit|path):(\d+):(\d+)$/.exec(key)
  if (!m) return null
  const cls = m[1] as PresetClass
  const id = Number(m[2])
  const preset = presetOf(cls, id)
  if (!preset) return null
  // a fly's or a wipe's side is the user's to change; any other effect drops the preset
  const family = (e: string) => e.replace(/-(left|right|up|down)$/, '')
  if (family(preset.effect) !== family(effect)) return null
  if (preset.sides === 'iris') {
    // another shape or an off-centre iris is no longer this preset
    if (irisPreset(params)?.id !== id) return null
    return { cls, id, sub: Number(m[3]) === 16 ? 16 : 32 }
  }
  return { cls, id, sub: subtypeNow(preset, Number(m[3]), effect, params) }
}

// PowerPoint's Wheel has 1, 2, 3, 4 or 8 spokes (its filter wheel(n))
const WHEEL_SPOKES = [1, 2, 3, 4, 8]

/** a wheel's spokes as Wheel's subtype: the most PowerPoint has up to its own */
export function wheelSub(params: Record<string, unknown> | undefined): number {
  const n = Math.round(Number(params?.spokes ?? 1)) || 1
  return Math.max(...WHEEL_SPOKES.filter((s) => s <= n), 1)
}

// Box, Circle, Diamond and Plus as the iris's shapes; subtype 32 opens out, 16 closes in
const IRIS_SHAPES: Record<string, number> = { rectangle: 4, circle: 6, diamond: 8, cross: 13 }

/** an iris from the centre as its PowerPoint preset (opening out), or null */
export function irisPreset(
  params: Record<string, unknown> | undefined,
): { cls: PresetClass; id: number; sub: number } | null {
  const centred = Number(params?.x ?? 50) === 50 && Number(params?.y ?? 50) === 50
  const id = IRIS_SHAPES[String(params?.shape ?? 'circle')]
  return centred && id ? { cls: 'entr', id, sub: 32 } : null
}

// Split's subtypes (LibreOffice's convert_subtype list): the line's direction, doors in or out
const SPLIT_SUBS: Record<number, { axis: string; inward: boolean }> = {
  21: { axis: 'vertical', inward: true },
  26: { axis: 'horizontal', inward: true },
  37: { axis: 'vertical', inward: false },
  42: { axis: 'horizontal', inward: false },
}
const SPLIT_DEFAULT = 21

/** a Split subtype as `barn-door` params (its defaults left out) */
function splitParams(sub: number): Record<string, string | boolean> | undefined {
  const { axis, inward } = SPLIT_SUBS[sub] ?? SPLIT_SUBS[SPLIT_DEFAULT]!
  const params: Record<string, string | boolean> = {}
  if (axis !== 'vertical') params.axis = axis
  if (inward) params.inward = true
  return Object.keys(params).length ? params : undefined
}

/** `barn-door` params as Split's subtype */
export function splitSub(params: Record<string, unknown> | undefined): number {
  const axis = params?.axis === 'horizontal' ? 'horizontal' : 'vertical'
  const inward = params?.inward === true
  const hit = Object.entries(SPLIT_SUBS).find(([, s]) => s.axis === axis && s.inward === inward)
  return Number(hit![0])
}
