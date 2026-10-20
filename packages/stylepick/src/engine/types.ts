// SPDX-License-Identifier: Apache-2.0
/** The style the engine writes: each item's option id and values (docs/spec/stylepick.md 5.8.11). */
import type { ColourValues } from '../items/colour'
import type { LayoutValues } from '../items/layout'
import type { MotionValues } from '../items/motion'
import type { OrnamentValues } from '../items/ornaments'
import type { TextureValues } from '../items/texture'
import type {
  ChartValues,
  FontValues,
  IconValues,
  Item,
  LineValues,
  PhotoValues,
  ShapeValues,
} from '../items/types'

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
