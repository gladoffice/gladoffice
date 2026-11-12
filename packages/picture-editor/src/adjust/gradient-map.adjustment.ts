// SPDX-License-Identifier: Apache-2.0
// Gradient map (docs/spec/picture-editor.md, More adjustments): each pixel's luma picks its
// colour on a gradient from `from` (dark) to `to` (light): the foreground and background
// colours, or two colours of its own; Reverse swaps the ends. Alpha unchanged.
import { clamp, hexRgb, luma, rgbHex } from './maths'
import { defineAdjustment } from './registry'

type V = { colors: 'foregroundToBackground' | 'twoColors'; from: string; to: string; reverse: boolean }

type PsdStop = { color?: { r?: number; g?: number; b?: number }; location?: number }

const fromPsd = (stop: PsdStop | undefined, fallback: string) =>
  stop?.color ? rgbHex([stop.color.r ?? 0, stop.color.g ?? 0, stop.color.b ?? 0]) : fallback

export default defineAdjustment<V>({
  id: 'gradientMap',
  name: 'gradientMap',
  order: 100,
  defaults: (ctx) => ({
    colors: 'foregroundToBackground',
    from: ctx ? rgbHex(ctx.rgb('foreground')) : '#000000',
    to: ctx ? rgbHex(ctx.rgb('background')) : '#ffffff',
    reverse: false,
  }),
  apply: (v, src, dst) => {
    const [a, b] = v.reverse ? [hexRgb(v.to), hexRgb(v.from)] : [hexRgb(v.from), hexRgb(v.to)]
    const map = new Uint8Array(256 * 3)
    for (let g = 0; g < 256; g++) for (let c = 0; c < 3; c++) map[g * 3 + c] = clamp(a[c]! + ((b[c]! - a[c]!) * g) / 255)
    const s = src.data
    const o = dst.data
    for (let i = 0; i < s.length; i += 4) {
      const g = Math.round(luma(s[i]!, s[i + 1]!, s[i + 2]!)) * 3
      o[i] = map[g]!
      o[i + 1] = map[g + 1]!
      o[i + 2] = map[g + 2]!
      o[i + 3] = s[i + 3]!
    }
  },
  dialog: () => import('./GradientMap.svelte'),
  psd: {
    type: 'gradient map',
    // a gradient of more stops keeps its two ends
    read: (a) => {
      const stops = [...((a.colorStops ?? []) as PsdStop[])].sort((x, y) => (x.location ?? 0) - (y.location ?? 0))
      return { colors: 'twoColors', from: fromPsd(stops[0], '#000000'), to: fromPsd(stops.at(-1), '#ffffff'), reverse: !!a.reverse }
    },
    write: (v) => {
      const color = (hex: string) => {
        const [r, g, b] = hexRgb(hex)
        return { r, g, b }
      }
      return {
        type: 'gradient map',
        gradientType: 'solid',
        reverse: v.reverse,
        colorStops: [
          { color: color(v.from), location: 0, midpoint: 0.5 },
          { color: color(v.to), location: 1, midpoint: 0.5 },
        ],
        opacityStops: [
          { opacity: 1, location: 0, midpoint: 0.5 },
          { opacity: 1, location: 1, midpoint: 0.5 },
        ],
      }
    },
  },
})
