// SPDX-License-Identifier: Apache-2.0
import type { DocTheme, ShapeElement, ThemeColorSlot } from '../types'
import { mixColors } from './color'
import { presetShadow } from './shadow'

/**
 * PowerPoint's Shape Styles (docs/spec/editors.md, Shape Styles): fill and outline
 * combinations in the theme's colours. Each row is one style; its columns are Dark 1 and
 * the six accents.
 */

export const SHAPE_STYLES = [
  'outline',
  'fill',
  'fill-light-outline',
  'subtle',
  'moderate',
  'intense',
  'dashed',
] as const
export type ShapeStyleId = (typeof SHAPE_STYLES)[number]

/** the theme colours a style row comes in */
export const STYLE_SLOTS: readonly ThemeColorSlot[] = [
  'dk1',
  'accent1',
  'accent2',
  'accent3',
  'accent4',
  'accent5',
  'accent6',
]

/** what a style sets on a shape */
type ShapeLook = Pick<ShapeElement, 'fill' | 'stroke' | 'strokeWidth' | 'strokeStyle'> & {
  shadow?: ShapeElement['shadow']
}

/** a style in one theme colour, on a page `scale` times 1080 px high (1 pt = 2 px there) */
export function shapeStyle(
  style: ShapeStyleId,
  slot: ThemeColorSlot,
  theme: DocTheme,
  scale = 1,
): ShapeLook {
  const color = theme.colors[slot]
  const light = theme.colors.lt1
  const pt = (n: number) => Math.round(n * 2 * scale * 100) / 100
  const solid = { strokeStyle: 'solid' as const }
  switch (style) {
    case 'outline':
      return { fill: light, stroke: color, strokeWidth: pt(1), ...solid }
    case 'fill':
      return { fill: color, stroke: mixColors(color, '#000000', 0.5), strokeWidth: pt(1), ...solid }
    case 'fill-light-outline':
      return { fill: color, stroke: light, strokeWidth: pt(1), ...solid }
    case 'subtle':
      return { fill: mixColors(color, '#ffffff', 0.8), stroke: color, strokeWidth: pt(1), ...solid }
    case 'moderate':
      return {
        fill: {
          type: 'linear',
          angle: 180,
          stops: [
            { color: mixColors(color, '#ffffff', 0.4), offset: 0 },
            { color, offset: 0.5 },
            { color: mixColors(color, '#000000', 0.2), offset: 1 },
          ],
        },
        stroke: color,
        strokeWidth: 0,
        ...solid,
      }
    case 'intense':
      return {
        fill: color,
        stroke: light,
        strokeWidth: pt(3),
        ...solid,
        shadow: presetShadow('outer-b', scale),
      }
    case 'dashed':
      return { fill: 'transparent', stroke: color, strokeWidth: pt(2), strokeStyle: 'dashed' }
  }
}

/** Apply a look: it replaces the shape's fill, outline and shadow, and their extras. */
export function applyShapeLook(el: ShapeElement, look: ShapeLook): void {
  Object.assign(el, { ...look, fill: structuredClone(look.fill) })
  if (!look.shadow) delete el.shadow
  for (const k of [
    'fillImage',
    'fillPattern',
    'fillSketch',
    'strokeGradient',
    'strokeCompound',
    'strokeCap',
    'strokeJoin',
  ] as const)
    delete el[k]
}
