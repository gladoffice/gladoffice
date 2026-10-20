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

/** The `from-style:<id>` colour option from the style's accepted stimulus pictures. */
export function colourFromStyle(styleId: string, root: string): ItemOption<ColourValues> {
  const pictures = readJson<Picture[]>('stimuli/manifest.json', root).filter(
    (p) => p.style === styleId && p.status === 'accepted',
  )
  const swatch = [...new Set(pictures.flatMap((p) => p.palette.map((c) => c.hex)))]
  return colourFromSwatch(styleId, swatch)
}
