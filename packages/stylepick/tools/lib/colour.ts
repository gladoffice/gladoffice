// SPDX-License-Identifier: Apache-2.0
import { colourFromSwatch, type ColourValues } from '../../src/items/colour'
import type { ItemOption } from '../../src/items/types'
import { readJson } from './data'

interface Picture {
  id: string
  style: string
  theme: string
  status: string
  palette: { hex: string; area: number }[]
}

/**
 * Each style's palette hexes from its accepted still and scene pictures, in manifest order.
 * Person pictures (theme `person`) came later; style colours stay with still and scene.
 */
export function styleSwatches(root: string): Map<string, string[]> {
  const swatches = new Map<string, string[]>()
  for (const p of readJson<Picture[]>('stimuli/manifest.json', root))
    if (p.status === 'accepted' && (p.theme === 'still' || p.theme === 'scene'))
      swatches.set(p.style, [...(swatches.get(p.style) ?? []), ...p.palette.map((c) => c.hex)])
  return swatches
}

/** The `from-style:<id>` colour options of these styles, from their accepted still and scene pictures. */
export function coloursFromStyles(styleIds: string[], root: string): ItemOption<ColourValues>[] {
  const swatches = styleSwatches(root)
  return styleIds.map((id) => colourFromSwatch(id, [...new Set(swatches.get(id) ?? [])]))
}

export const colourFromStyle = (styleId: string, root: string) =>
  coloursFromStyles([styleId], root)[0]!
