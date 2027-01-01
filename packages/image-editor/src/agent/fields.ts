// SPDX-License-Identifier: Apache-2.0
import type { Field } from './catalog'
import { MAX_AREA, MAX_SIDE } from '../doc'
import { WARP_STYLES, type TextWarp } from '../text/warp'

/** the largest picture of this engine, as the guide and a refusal say it */
export const LARGEST_SIZE = `${MAX_SIDE} px a side and ${Math.round(MAX_AREA / 1e6)} megapixels`

export const num = (min?: number, max?: number, description?: string, integer = false): Field => ({
  type: 'number',
  ...(min !== undefined ? { min } : {}),
  ...(max !== undefined ? { max } : {}),
  ...(integer ? { integer } : {}),
  ...(description ? { description } : {}),
})
export const int = (min?: number, max?: number, description?: string) =>
  num(min, max, description, true)
export const req = (field: Field): Field => ({ ...field, required: true })

export const LAYER = int(
  0,
  undefined,
  'layer index from image_read (0 is the bottom); default the active layer',
)

export const LAYERS: Field = {
  type: 'array',
  items: int(0, undefined, 'layer index from image_read'),
  minItems: 1,
  maxItems: 1000,
  description:
    'instead of layer: several indices at once, a group for its layers; the last one listed becomes active',
}

/** a picture coordinate; `where` says its range */
export const COORD = (where = 'any'): Field => num(undefined, undefined, `picture px, ${where}`)
export const POINT = {
  type: 'array',
  items: COORD(),
  minItems: 2,
  maxItems: 2,
  description: '[x, y] in picture pixels',
} satisfies Field

/** the style and Text options both `text` and `editText` take */
export const TEXT_LOOK: Record<string, Field> = {
  bold: { type: 'boolean' },
  italic: { type: 'boolean' },
  underline: { type: 'boolean' },
  vertical: { type: 'boolean' },
  strokeWidth: num(0, 50, 'px'),
  strokeColor: { type: 'color' },
  shadow: { type: 'boolean' },
}

/** Warp Text, as the Text options' Warp text dialog sets it (Tools › Text: Warp Text) */
export const WARP: Field = {
  type: 'object',
  description: 'Warp Text: Photoshop\'s warp styles; style "none" removes the warp',
  fields: {
    style: { type: 'enum', values: ['none', ...WARP_STYLES], required: true },
    bend: num(-100, 100, '%, default 50'),
    distortH: num(-100, 100, 'Horizontal Distortion %, default 0'),
    distortV: num(-100, 100, 'Vertical Distortion %, default 0'),
    vertical: { type: 'boolean', description: "Photoshop's Vertical: the warp runs down the text" },
  },
}

/** a `warp` field's warp: none for style "none", undefined when not given */
export function warpOf(raw: unknown): TextWarp | null | undefined {
  if (raw === undefined) return undefined
  const w = raw as {
    style: string
    bend?: number
    distortH?: number
    distortV?: number
    vertical?: boolean
  }
  if (w.style === 'none') return null
  return {
    style: w.style as TextWarp['style'],
    bend: w.bend ?? 50,
    h: w.distortH ?? 0,
    v: w.distortV ?? 0,
    ...(w.vertical ? { vertical: true } : {}),
  }
}
