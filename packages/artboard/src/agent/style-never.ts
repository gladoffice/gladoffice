// SPDX-License-Identifier: Apache-2.0
/**
 * A style's never list (docs/spec/stylepick.md 4.5): the shape stylepick's data has and the
 * `style` check of `design_check` reads (critic-style.ts), and the hue families both use. Light:
 * stylepick's tools import it without the critic.
 */
import { parseColor } from '@gladoffice/ui/color'
import { rgbToHsl } from '@gladoffice/ui/swatches'
import type { ArtboardDocument } from '../types'

export const NEVER_HUES = [
  'red',
  'orange',
  'yellow',
  'green',
  'cyan',
  'blue',
  'purple',
  'pink',
] as const
export type NeverHue = (typeof NEVER_HUES)[number]

export const NEVER_FLAGS = ['gradient', 'shadow', 'soft-shadow', 'glow'] as const
export type NeverFlag = (typeof NEVER_FLAGS)[number]

/** the items a never list may name (stylepick's eleven) */
export const NEVER_ITEMS = [
  'colour',
  'fonts',
  'lines',
  'shapes',
  'layout',
  'motion',
  'texture',
  'ornaments',
  'icons',
  'charts',
  'photos',
] as const
export type NeverItem = (typeof NEVER_ITEMS)[number]

/** What a style never uses: option ids per item, hue families, flags, the largest corner. */
export type StyleNever = Partial<Record<NeverItem, string[]>> & {
  hues?: NeverHue[]
  flags?: NeverFlag[]
  /** corner radius, a fraction of the shorter side */
  maxRadius?: number
}

/** A style's never list and its own option of every item (the allowed alternatives). */
export interface StyleRules {
  style: string
  never: StyleNever
  own: Partial<Record<NeverItem, string>>
  /** the style's own options could not be read (offline): the fixes say so */
  ownUnread?: true
}

/**
 * The corner of a picture mask that rounds a rectangle's corners, a share of the shorter side;
 * any other mask (a circle, a blob, a star) is a shape, not a corner. stylepick's never filter
 * and the `style` check read the same table (stylepick.md 4.5).
 */
export const MASK_CORNERS: Readonly<Record<string, number>> = {
  'rounded-rect': 0.12,
  squircle: 0.22,
  pill: 0.5,
  arch: 0.5,
}

/** upper bounds (degrees) of the HSL hue of each family, in order; red wraps around */
const HUE_BOUNDS: [number, NeverHue][] = [
  // vermilion (#E8541C, 17°) is a red
  [20, 'red'],
  [40, 'orange'],
  [70, 'yellow'],
  [165, 'green'],
  [195, 'cyan'],
  [255, 'blue'],
  [290, 'purple'],
  [345, 'pink'],
  [360, 'red'],
]

/**
 * A colour's hue family; undefined for a neutral (grey, near black or near white, as the
 * critic's colour families count them), a faint colour or no colour.
 */
export function hueFamily(colour: unknown): NeverHue | undefined {
  const c = typeof colour === 'string' ? parseColor(colour) : null
  if (!c || c.a < 0.2) return undefined
  const max = Math.max(c.r, c.g, c.b)
  if ((max - Math.min(c.r, c.g, c.b)) / 255 < 0.12 || max < 40) return undefined
  const h = rgbToHsl(c.r / 255, c.g / 255, c.b / 255).h * 360
  return HUE_BOUNDS.find(([bound]) => h < bound)![1]
}

/** The style the document is in: the one whose own colours it records, else none. */
export function documentStyle(doc: ArtboardDocument): string | undefined {
  const colour = doc.design?.items.colour
  return colour?.startsWith('from-style:') ? colour.slice('from-style:'.length) : undefined
}
