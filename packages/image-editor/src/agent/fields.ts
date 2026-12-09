// SPDX-License-Identifier: Apache-2.0
import type { Field } from './catalog'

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
