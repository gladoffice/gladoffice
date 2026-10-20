// SPDX-License-Identifier: Apache-2.0
/**
 * The item data the engine reads, imported statically: only this entry loads it, so the
 * catalogue entry and the initial bundle do not grow (docs/spec/stylepick.md 5.8.11).
 */
import charts from '../../data/items/charts.json'
import colour from '../../data/items/colour.json'
import fonts from '../../data/items/fonts.json'
import iconNames from '../../data/items/icon-names.json'
import icons from '../../data/items/icons.json'
import layout from '../../data/items/layout.json'
import lines from '../../data/items/lines.json'
import motion from '../../data/items/motion.json'
import ornaments from '../../data/items/ornaments.json'
import photos from '../../data/items/photos.json'
import shapes from '../../data/items/shapes.json'
import styleColours from '../../data/items/style-colours.json'
import texture from '../../data/items/texture.json'
import version from '../../data/items/version.json'
import defaults from '../../data/defaults.json'
import styles from '../../data/styles.json'
import type { Item, ItemOption } from '../items/types'

type Options = { id: string; values: unknown }[]
const FILES: Record<Item, Options[]> = {
  colour: [colour, styleColours],
  fonts: [fonts],
  lines: [lines],
  shapes: [shapes],
  layout: [layout],
  motion: [motion],
  texture: [texture],
  ornaments: [ornaments],
  icons: [icons],
  charts: [charts],
  photos: [photos],
}

export const DATA_VERSION: number = version.version

let byItem: Map<Item, Map<string, ItemOption<unknown>>> | undefined
/** An item's option by id (colour: the palettes, then the styles' own colours). */
export function optionOf(item: Item, id: string): ItemOption<unknown> | undefined {
  byItem ??= new Map(
    (Object.keys(FILES) as Item[]).map((k) => [
      k,
      new Map(FILES[k].flat().map((o) => [o.id, o as ItemOption<unknown>])),
    ]),
  )
  return byItem.get(item)?.get(id)
}

/** A style's options per item, default first. */
export function defaultsOf(styleId: string): Record<Item, string[]> | undefined {
  return (defaults as Record<string, Record<Item, string[]>>)[styleId]
}

let names: Map<string, Record<string, string>> | undefined
/** A style's catalogue name. */
export function styleName(styleId: string): Record<string, string> | undefined {
  names ??= new Map(styles.map((s) => [s.id, s.name as Record<string, string>]))
  return names.get(styleId)
}

/** Lucide ↔ Phosphor icon names (data/items/icon-names.json). */
export const ICON_NAMES = iconNames
