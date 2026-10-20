// SPDX-License-Identifier: Apache-2.0
/** A style id plus tuned items → the option values the engine writes (docs/spec/stylepick.md 5.8.11). */
import type { ColourValues } from '../items/colour'
import type { LayoutValues } from '../items/layout'
import type { MotionValues } from '../items/motion'
import type { OrnamentValues } from '../items/ornaments'
import type { TextureValues } from '../items/texture'
import {
  ITEMS,
  type ChartValues,
  type FontValues,
  type IconValues,
  type Item,
  type LineValues,
  type PhotoValues,
  type ShapeValues,
} from '../items/types'
import { DATA_VERSION, defaultsOf, optionOf, styleName } from './data'

export interface ResolvedStyle {
  id: string
  name: Record<string, string>
  version: number
  items: Record<Item, string>
  values: {
    colour: ColourValues
    fonts: FontValues
    lines: LineValues
    shapes: ShapeValues
    layout: LayoutValues
    motion: MotionValues
    texture: TextureValues
    ornaments: OrnamentValues
    icons: IconValues
    charts: ChartValues
    photos: PhotoValues
  }
}

/** Throws an Error naming the id for an unknown style (unless `items` names all eleven), item or option. */
export function resolveStyle(id: string, items: Partial<Record<Item, string>> = {}): ResolvedStyle {
  for (const key of Object.keys(items))
    if (!(ITEMS as readonly string[]).includes(key)) throw new Error(`unknown style item ${key}`)
  const defaults = defaultsOf(id)
  if (!defaults && ITEMS.some((item) => !items[item])) throw new Error(`unknown style ${id}`)
  const chosen = {} as Record<Item, string>
  const values = {} as Record<Item, unknown>
  for (const item of ITEMS) {
    const optionId = items[item] ?? defaults![item][0]!
    const option = optionOf(item, optionId)
    if (!option) throw new Error(`unknown ${item} option ${optionId}`)
    chosen[item] = optionId
    values[item] = option.values
  }
  return {
    id,
    name: styleName(id) ?? { en: id },
    version: DATA_VERSION,
    items: chosen,
    values: values as ResolvedStyle['values'],
  }
}
