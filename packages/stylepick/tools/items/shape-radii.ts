// SPDX-License-Identifier: Apache-2.0
/**
 * Per-element radius of the authored shape options (docs/spec/stylepick.md 4.2, Per-element
 * radius): the options that give cards, buttons, inputs, pictures or badges corners of their
 * own. The rest keep one `radius` for cards and pictures and leave plates as they are.
 */
import type { ItemOption, RadiusRole, ShapeValues } from '../../src/items/types'

type Radii = Partial<Record<RadiusRole, number>>
/** buttons, inputs and badges square too */
const SQUARE_CONTROLS: Radii = { button: 0, input: 0, badge: 0 }

export const SHAPE_RADII: Record<string, Radii> = {
  // Swiss: square everything
  square: SQUARE_CONTROLS,
  'square-outline': SQUARE_CONTROLS,
  // square controls under a hard shadow
  'hard-offset': SQUARE_CONTROLS,
  brutal: SQUARE_CONTROLS,
  // near-square cards with pill buttons
  crisp: { button: 0.5, input: 0.12, badge: 0.5 },
  // pill controls; cards no longer stadiums
  pill: { card: 0.06, button: 0.5, input: 0.5, badge: 0.5 },
  // Bauhaus medallions: round pictures, square cards, pill controls
  'circle-frame': { card: 0, button: 0.5, input: 0.5, badge: 0.5 },
}

/** The shape options with their radii, right after `radius` as the data files write them. */
export const withRadii = (options: ItemOption<ShapeValues>[]): ItemOption<ShapeValues>[] =>
  options.map((o) => {
    const radii = SHAPE_RADII[o.id]
    if (!radii) return o
    const { radius, ...rest } = o.values
    return { ...o, values: { radius, radii: { ...radii }, ...rest } }
  })
