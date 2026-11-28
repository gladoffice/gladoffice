// SPDX-License-Identifier: Apache-2.0
// Typing in a shape (docs/spec/editors/design-editing.md, PowerPoint and Canva habits, Typing
// in a shape): a shape has no text of its own, so its text is a text box grouped with it, the
// structure the PowerPoint import makes for a shape with text (pptx-artboard import-nodes.ts).
import type { CanvasElement, GroupElement, Page, TextElement } from '../types'
import { findContainer } from './pages'
import { pathTo } from './deep-select'
import { uid } from './id'

/** a group of a shape and a text box over it: the text, else null */
const textOf = (el: CanvasElement | undefined): TextElement | null =>
  el?.type === 'group' &&
  el.children.length === 2 &&
  el.children[0]!.type === 'shape' &&
  el.children[1]!.type === 'text'
    ? el.children[1]
    : null

/** the text of the shape-and-text group `id` is, or holds as its shape; null for any other */
export function shapeTextOf(page: Page, id: string): TextElement | null {
  const path = pathTo(page, id)
  const parent = path.at(-2)
  return (
    textOf(path.at(-1)) ??
    (parent?.type === 'group' && parent.children[0]!.id === id ? textOf(parent) : null)
  )
}

/**
 * Put the shape `id` and `text` (sized to the shape, at 0,0) in a new group in the shape's
 * place, box and turn (mutates `page`). The group's id, or null when `id` is not a shape.
 */
export function wrapShapeText(page: Page, id: string, text: TextElement): string | null {
  const hit = findContainer(page, id)
  const shape = hit?.list[hit.index]
  if (!hit || shape?.type !== 'shape') return null
  const group: GroupElement = {
    id: uid(),
    type: 'group',
    x: shape.x,
    y: shape.y,
    width: shape.width,
    height: shape.height,
    rotation: shape.rotation,
    opacity: 1,
    children: [
      { ...shape, x: 0, y: 0, rotation: 0 },
      { ...text, x: 0, y: 0, width: shape.width, height: shape.height, rotation: 0 },
    ],
    ...(shape.name ? { name: shape.name } : {}),
  }
  hit.list.splice(hit.index, 1, group)
  return group.id
}
