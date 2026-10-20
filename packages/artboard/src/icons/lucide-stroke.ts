// SPDX-License-Identifier: Apache-2.0
// A Lucide icon's line weight for each icon weight (docs/spec/editors.md, Icons). Its own
// module without runtime imports, so the DOM-free model entry and the style engine can
// read it without the icon loader.
import type { IconWeight } from '../types'

/** a Lucide icon's line weight for a weight (Lucide has no fills) */
export const LUCIDE_STROKE: Record<IconWeight, number> = {
  thin: 1,
  light: 1.5,
  regular: 2,
  bold: 2.75,
  fill: 2,
  duotone: 2,
}
