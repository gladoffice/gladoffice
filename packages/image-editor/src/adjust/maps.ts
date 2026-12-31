// SPDX-License-Identifier: Apache-2.0
// The values and pixel maps of the adjustments a look chains (docs/spec/image-editor.md, Looks),
// apart from their definitions: a definition names its dialog, a Svelte component, and the
// filter worker that runs a look is bundled without Svelte's compiler. Each
// `<name>.adjustment.ts` takes its defaults and map from here.
import type { AdjustmentDef, Values } from './registry'
import {
  brightnessContrast as brightnessContrastTone,
  clamp,
  curveTone,
  hexRgb,
  hslShift,
  hueSaturation as hueSaturationMap,
  tableOf,
  tables,
  temperatureTintGains,
  type Point,
  type Render,
  type Tone,
} from './maths'

/** an adjustment's values and pixel map, without its dialog */
export type PixelMap<V extends Values = Values> = Pick<
  AdjustmentDef<V>,
  'id' | 'defaults' | 'tones' | 'apply'
>

/** the adjustment as a pixel map */
export function renderOf(def: Pick<AdjustmentDef, 'tones' | 'apply'>, values: Values): Render {
  if (def.tones) {
    const steps = def.tones(values).map((step) => step.map(tableOf))
    const [r, g, b] = [0, 1, 2].map((c) =>
      steps.map((step) => step[c]!).reduce((first, then) => first.map((v) => then[v]!)),
    )
    return tables(r!, g!, b!)
  }
  return (src, dst) => def.apply!(values, src, dst)
}

/** the same tone for red, green and blue */
export const everyChannel = (tone: Tone): [Tone, Tone, Tone] => [tone, tone, tone]

export type BrightnessContrast = { brightness: number; contrast: number }
export const brightnessContrast: PixelMap<BrightnessContrast> = {
  id: 'brightnessContrast',
  defaults: () => ({ brightness: 0, contrast: 0 }),
  tones: (v) => [everyChannel(brightnessContrastTone(v.brightness, v.contrast))],
}

export type HueSaturation = { hue: number; saturation: number; lightness: number }
export const hueSaturation: PixelMap<HueSaturation> = {
  id: 'hueSaturation',
  defaults: () => ({ hue: 0, saturation: 0, lightness: 0 }),
  apply: (v, src, dst) => hueSaturationMap(src, dst, v.hue, v.saturation, v.lightness),
}

export type TemperatureTint = { temperature: number; tint: number }
export const temperatureTint: PixelMap<TemperatureTint> = {
  id: 'temperatureTint',
  defaults: () => ({ temperature: 0, tint: 0 }),
  tones: (v) => [
    temperatureTintGains(v.temperature, v.tint).map((k) => (x: number) => x * k) as [
      Tone,
      Tone,
      Tone,
    ],
  ],
}

export const straight = (): Point[] => [
  [0, 0],
  [255, 255],
]
export type Curves = { curves: Point[][] }
export const curves: PixelMap<Curves> = {
  id: 'curves',
  defaults: () => ({ curves: [straight(), straight(), straight(), straight()] }),
  tones: ({ curves }) => {
    const [all, r, g, b] = curves.map(curveTone)
    return [[r!, g!, b!], everyChannel(all!)]
  },
}

/** [Cyan–Red, Magenta–Green, Yellow–Blue] */
export type Shift = [number, number, number]
export type ColorBalance = {
  shadows: Shift
  midtones: Shift
  highlights: Shift
  preserveLuminosity: boolean
}
const unit = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

/** HSL with lightness `l` and the hue and saturation of (r, g, b) (each 0–1), as 0–255 */
function withLightness(r: number, g: number, b: number, l: number): [number, number, number] {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l0 = (max + min) / 2
  if (max === min) return [l * 255, l * 255, l * 255]
  const s = l0 > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min)
  // the same hue and saturation at the new lightness: scale the distance from grey
  const c = (1 - Math.abs(2 * l - 1)) * s
  const c0 = max - min
  return [r, g, b].map((v) => (l + ((v - l0) / c0) * c) * 255) as [number, number, number]
}

export const colorBalance: PixelMap<ColorBalance> = {
  id: 'colorBalance',
  defaults: () => ({
    shadows: [0, 0, 0],
    midtones: [0, 0, 0],
    highlights: [0, 0, 0],
    preserveLuminosity: true,
  }),
  apply: (v, src, dst) => {
    // masks for the three ranges that add up to 1 over the lightness (ramps of width A at B
    // and 1 − B), so the same shift everywhere is a shift of the whole range
    const A = 0.25
    const B = 1 / 3
    const SCALE = 0.7 / 100
    const s = src.data
    const o = dst.data
    for (let i = 0; i < s.length; i += 4) {
      const r = s[i]! / 255
      const g = s[i + 1]! / 255
      const b = s[i + 2]! / 255
      const l = (Math.max(r, g, b) + Math.min(r, g, b)) / 2
      const ws = unit((l - B) / -A + 0.5) * SCALE
      const wm = unit((l - B) / A + 0.5) * unit((l + B - 1) / -A + 0.5) * SCALE
      const wh = unit((l + B - 1) / A + 0.5) * SCALE
      const out = [r, g, b].map((c, k) =>
        unit(c + v.shadows[k]! * ws + v.midtones[k]! * wm + v.highlights[k]! * wh),
      ) as [number, number, number]
      const [rr, gg, bb] = v.preserveLuminosity ? withLightness(...out, l) : out.map((c) => c * 255)
      o[i] = clamp(rr!)
      o[i + 1] = clamp(gg!)
      o[i + 2] = clamp(bb!)
      o[i + 3] = s[i + 3]!
    }
  },
}

type HslShift = { hue: number; saturation: number; lightness: number }
export const HSL_PARTS = [
  'master',
  'reds',
  'yellows',
  'greens',
  'cyans',
  'blues',
  'magentas',
] as const
export type HslRanges = Record<(typeof HSL_PARTS)[number], HslShift>
const none = (): HslShift => ({ hue: 0, saturation: 0, lightness: 0 })

/** how much of the range centred on `centre` degrees a hue `h` (degrees) is */
function share(h: number, centre: number): number {
  const d = Math.abs(((h - centre + 540) % 360) - 180)
  return d <= 15 ? 1 : d >= 45 ? 0 : (45 - d) / 30
}

/** the usual place of the `i`th range in Photoshop's Hue/Saturation: `share`'s own fade in from a to b, and out from c to d */
export function rangePlace(i: number) {
  const at = (d: number) => (i * 60 + d + 360) % 360
  return { a: at(-45), b: at(-15), c: at(15), d: at(45) }
}

/**
 * the colour ranges a Photoshop Hue/Saturation changes: `none`, or all in their `usual` places, as
 * HSL by colour has them, or some `moved` by hand
 */
export function hueRanges(adjustment: object): 'none' | 'usual' | 'moved' {
  const parts = adjustment as Partial<Record<string, HslShift & ReturnType<typeof rangePlace>>>
  const used = HSL_PARTS.slice(1).flatMap((p, i) => {
    const r = parts[p]
    const place = rangePlace(i)
    return r && (r.hue || r.saturation || r.lightness)
      ? [(['a', 'b', 'c', 'd'] as const).every((k) => (r[k] - place[k]) % 360 === 0)]
      : []
  })
  return !used.length ? 'none' : used.every(Boolean) ? 'usual' : 'moved'
}

export const hslRanges: PixelMap<HslRanges> = {
  id: 'hslRanges',
  defaults: () => Object.fromEntries(HSL_PARTS.map((p) => [p, none()])) as HslRanges,
  apply: (v, src, dst) => {
    const ranges = HSL_PARTS.slice(1).map((p, i) => ({ shift: v[p], centre: i * 60 }))
    const used = ranges.filter((r) => r.shift.hue || r.shift.saturation || r.shift.lightness)
    hslShift(src, dst, (h, out) => {
      out.hue = v.master.hue
      out.saturation = v.master.saturation
      out.lightness = v.master.lightness
      // a grey has no hue: Master only
      if (Number.isNaN(h)) return
      for (const { shift, centre } of used) {
        const k = share(h, centre)
        if (!k) continue
        out.hue += shift.hue * k
        out.saturation += shift.saturation * k
        out.lightness += shift.lightness * k
      }
    })
  },
}

export type BlackAndWhite = {
  reds: number
  yellows: number
  greens: number
  cyans: number
  blues: number
  magentas: number
  tint: boolean
  tintColor: string
}
/** the primary (by the largest channel) and the secondary (the two largest) of each order */
const PRIMARY = ['reds', 'greens', 'blues'] as const
const SECONDARY: Record<string, keyof BlackAndWhite> = {
  '01': 'yellows',
  '12': 'cyans',
  '02': 'magentas',
}

export const blackAndWhite: PixelMap<BlackAndWhite> = {
  id: 'blackAndWhite',
  defaults: () => ({
    reds: 40,
    yellows: 60,
    greens: 40,
    cyans: 60,
    blues: 20,
    magentas: 80,
    tint: false,
    tintColor: '#e1d3b3',
  }),
  apply: (v, src, dst) => {
    const tint = hexRgb(v.tintColor)
    const s = src.data
    const o = dst.data
    for (let i = 0; i < s.length; i += 4) {
      const c = [s[i]!, s[i + 1]!, s[i + 2]!]
      // the channels largest first (ties keep red, green, blue order)
      const order = [0, 1, 2].sort((a, b) => c[b]! - c[a]! || a - b)
      const [hi, mid, lo] = order as [number, number, number]
      const secondary = SECONDARY[[hi, mid].sort().join('')]!
      const grey = clamp(
        c[lo]! +
          ((c[hi]! - c[mid]!) * (v[PRIMARY[hi]!] as number)) / 100 +
          ((c[mid]! - c[lo]!) * (v[secondary] as number)) / 100,
      )
      for (let k = 0; k < 3; k++)
        o[i + k] = !v.tint
          ? grey
          : grey <= 128
            ? clamp((tint[k]! * grey) / 128)
            : clamp(tint[k]! + ((255 - tint[k]!) * (grey - 128)) / 127)
      o[i + 3] = s[i + 3]!
    }
  },
}
