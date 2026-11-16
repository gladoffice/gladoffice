// SPDX-License-Identifier: Apache-2.0
// A native SVG asset's swatches (docs/spec/svg-asset-library.md, 11): the asset group an
// element belongs to, and a swatch change recolouring every shape of it that names the swatch.
import { recolourSwatch, swatchColor, type SwatchTone } from '@gladoffice/ui/swatches'
import type { CanvasElement, GroupElement } from '../types'

/** the nearest asset group holding `id` (or being it), or null */
export function assetGroupOf(elements: readonly CanvasElement[], id: string): GroupElement | null {
  for (const el of elements) {
    if (el.type !== 'group') continue
    const inner = el.id === id ? null : assetGroupOf(el.children, id)
    if (inner) return inner
    if (el.assetSwatches?.length && (el.id === id || contains(el, id))) return el
  }
  return null
}

const contains = (group: GroupElement, id: string): boolean =>
  group.children.some((c) => c.id === id || (c.type === 'group' && contains(c, id)))

/** `hex`'s alpha (#rrggbbaa) put on `color` (#rrggbb) */
const keepAlpha = (color: string, hex: string) =>
  /^#[0-9a-f]{8}$/i.test(hex) ? `${color}${hex.slice(7)}` : color

/**
 * Set the swatch `ref` (`id`, its base, or `id.tone`) of the asset group to `color`, in place
 * (an immer draft): a base moves its tones by the same HSL offset (`recolourSwatch`), and
 * every fill, stroke and gradient stop inside that names the swatch takes its new colour,
 * keeping its own alpha.
 */
export function setAssetSwatch(group: GroupElement, ref: string, color: string): void {
  const hex = /^#[0-9a-f]{6}/i.exec(color)?.[0].toLowerCase()
  const [id, tone] = ref.split('.') as [string, SwatchTone | undefined]
  if (!hex || !group.assetSwatches?.some((s) => s.id === id)) return
  const swatches = group.assetSwatches.map((s) =>
    s.id !== id ? s : tone ? { ...s, tones: { ...s.tones, [tone]: hex } } : recolourSwatch(s, hex),
  )
  group.assetSwatches = swatches
  // a base moves its tones too; a tone only itself
  const named = (r: string | undefined): r is string =>
    !!r && (tone ? r === ref : r.split('.')[0] === id)
  const colour = (r: string, was: string) => {
    const c = swatchColor(swatches, r)
    return c ? keepAlpha(c.toLowerCase(), was) : was
  }
  const visit = (el: CanvasElement) => {
    if (el.type === 'group') return el.children.forEach(visit)
    if (el.type !== 'shape' || !el.swatch) return
    const { fill, stroke, stops } = el.swatch
    if (named(fill) && typeof el.fill === 'string') el.fill = colour(fill, el.fill)
    if (named(stroke) && el.stroke) el.stroke = colour(stroke, el.stroke)
    if (stops && typeof el.fill === 'object')
      el.fill.stops.forEach((s, i) => {
        const r = stops[i]
        if (named(r)) s.color = colour(r, s.color)
      })
  }
  group.children.forEach(visit)
}
