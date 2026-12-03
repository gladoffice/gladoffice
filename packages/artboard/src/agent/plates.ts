// SPDX-License-Identifier: Apache-2.0
/**
 * Button and badge plates (docs/spec/stylepick.md 5.8.5): stylepick gives them the shapes
 * option's control corners, and `design_check`'s `style` check leaves them out of `maxRadius`
 * (stylepick.md 4.5). One predicate for both, so the two never disagree.
 */
import { PLATE_SHAPES } from '../export/glad-names'
import type { CanvasElement, ShapeElement } from '../types'

const PLATE_DECOS = new Set(['ground', 'accent', 'card'])
const isPlateShape = (id: string) => (PLATE_SHAPES as readonly string[]).includes(id)
/** a control is at most this many times as tall as its label's box, */
const CONTROL_HEIGHT = 4
/** and at most this many px: a taller bar or panel with one cta is no button (5.8.5) */
const CONTROL_MAX = 96
const isIcon = (el: CanvasElement) => el.type === 'image' && el.generated?.kind === 'icon'

/**
 * Whether `group` is a button or a badge (5.8.5, Button and badge plates): its one text is a
 * `cta` (button) or a `tag` (badge), everything else in it is a shape or an icon, and it is
 * control-sized, at most four times as tall as that text's box and at most 96 px. A card
 * holding a cta link is no button.
 */
export function plateKind(group: CanvasElement): 'button' | 'badge' | null {
  if (group.type !== 'group') return null
  const texts = group.children.filter((c) => c.type === 'text')
  const label = texts.length === 1 ? texts[0]! : null
  const kind = label?.role === 'cta' ? 'button' : label?.role === 'tag' ? 'badge' : null
  if (!kind || !label || group.height > Math.min(CONTROL_MAX, CONTROL_HEIGHT * label.height))
    return null
  return group.children.every((c) => c === label || c.type === 'shape' || isIcon(c)) ? kind : null
}

/** the part of the group's box (children are placed relative to it) a child covers, px² */
const covered = (c: CanvasElement, group: CanvasElement) =>
  Math.max(0, Math.min(c.x + c.width, group.width) - Math.max(c.x, 0)) *
  Math.max(0, Math.min(c.y + c.height, group.height) - Math.max(c.y, 0))

/** the plates of a button or badge: ground, accent or card rectangles covering 80 % of it */
export function platesOf(group: CanvasElement): ShapeElement[] {
  if (group.type !== 'group' || !plateKind(group)) return []
  return group.children.filter(
    (c): c is ShapeElement =>
      c.type === 'shape' &&
      PLATE_DECOS.has(c.deco ?? '') &&
      isPlateShape(c.shapeId) &&
      Object.keys(c.adjust ?? {}).every((k) => k === 'adj') &&
      covered(c, group) >= 0.8 * group.width * group.height,
  )
}
