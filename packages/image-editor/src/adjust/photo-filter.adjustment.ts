// SPDX-License-Identifier: Apache-2.0
// Photo filter (docs/spec/image-editor.md, More adjustments and filters → Further adjustments): the colours seen through a
// coloured filter: each channel multiplied by the filter's, mixed in by Density (0–100 %);
// Preserve luminosity keeps each pixel's luma.
import { clamp, hexRgb, luma } from './maths'
import { defineAdjustment } from './registry'

type V = { color: string; density: number; preserveLuminosity: boolean }

const toHex = (c: Record<string, number> | undefined) =>
  c && 'r' in c
    ? `#${[c.r!, c.g!, c.b!].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`
    : '#ec8a00'

export default defineAdjustment<V>({
  id: 'photoFilter',
  name: 'photoFilter',
  order: 110,
  defaults: () => ({ color: '#ec8a00', density: 25, preserveLuminosity: true }),
  sliders: [{ key: 'density', min: 0, max: 100, unit: '%' }],
  colors: [{ key: 'color', label: 'filterColor' }],
  toggles: ['preserveLuminosity'],
  apply: (v, src, dst) => {
    const f = hexRgb(v.color).map((c) => c / 255)
    const k = v.density / 100
    const s = src.data
    const o = dst.data
    for (let i = 0; i < s.length; i += 4) {
      const r = s[i]!
      const g = s[i + 1]!
      const b = s[i + 2]!
      let rr = r + (r * f[0]! - r) * k
      let gg = g + (g * f[1]! - g) * k
      let bb = b + (b * f[2]! - b) * k
      if (v.preserveLuminosity) {
        const d = luma(r, g, b) - luma(rr, gg, bb)
        rr += d
        gg += d
        bb += d
      }
      o[i] = clamp(rr)
      o[i + 1] = clamp(gg)
      o[i + 2] = clamp(bb)
      o[i + 3] = s[i + 3]!
    }
  },
  dialog: () => import('./Sliders.svelte'),
  psd: {
    type: 'photo filter',
    read: (a) => ({
      color: toHex(a.color as Record<string, number> | undefined),
      density: Number(a.density ?? 25),
      preserveLuminosity: a.preserveLuminosity !== false,
    }),
    write: (v) => {
      const [r, g, b] = hexRgb(v.color)
      return {
        type: 'photo filter',
        color: { r, g, b },
        density: v.density,
        preserveLuminosity: v.preserveLuminosity,
      }
    },
  },
})
