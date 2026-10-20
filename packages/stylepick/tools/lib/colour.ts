// SPDX-License-Identifier: Apache-2.0
import { colourFromSwatch, type ColourValues } from '../../src/items/colour'
import type { ItemOption } from '../../src/items/types'
import { readJson } from './data'

interface Picture {
  id: string
  style: string
  status: string
  palette: { hex: string; area: number }[]
}

/** The `from-style:<id>` colour options of these styles, from their accepted stimulus pictures. */
export function coloursFromStyles(styleIds: string[], root: string): ItemOption<ColourValues>[] {
  const swatches = new Map<string, Set<string>>()
  for (const p of readJson<Picture[]>('stimuli/manifest.json', root))
    if (p.status === 'accepted')
      for (const c of p.palette)
        swatches.set(p.style, (swatches.get(p.style) ?? new Set()).add(c.hex))
  return styleIds.map((id) => colourFromSwatch(id, [...(swatches.get(id) ?? [])]))
}

export const colourFromStyle = (styleId: string, root: string) =>
  coloursFromStyles([styleId], root)[0]!
