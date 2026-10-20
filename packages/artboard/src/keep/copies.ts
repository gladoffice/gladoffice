// SPDX-License-Identifier: Apache-2.0
// Text copies (docs/spec/template-semantics.md, Keeping content, Text copies): a shadow
// or outline of a text is a second text box with the same words a few pixels off. The
// rule is infer-roles' (packages/templates/tools/infer-roles-core.mjs), which gives the
// role to one of the two; the other, without a role, follows it.
import type { CanvasElement, Page, TextElement } from '../types'

interface At {
  el: TextElement
  x: number
  y: number
}

/** a text that may be an original (it has a role) or a copy (it has none) */
const words = (el: TextElement) => el.text.trim()
const roled = (el: TextElement) => !!el.role || !!el.placeholder

/** `b` lies on `a`, off by less than 3 % of the page and half the larger box on each axis */
function onTop(a: At, b: At, page: { width: number; height: number }): boolean {
  const near = (d: number, side: number, x: number, y: number) =>
    Math.abs(d) < Math.min(0.03 * side, 0.5 * Math.max(x, y))
  return (
    near(a.x - b.x, page.width, a.el.width, b.el.width) &&
    near(a.y - b.y, page.height, a.el.height, b.el.height)
  )
}

/**
 * The text copies of a page: each text without a role that has the same words as a text
 * with a role (or a placeholder) and lies on it, mapped to that original (the nearest
 * one). Groups are searched too, at page coordinates.
 */
export function textCopies(
  page: Page,
  size: { width: number; height: number },
): Map<TextElement, TextElement> {
  const area = { width: size.width, height: page.height ?? size.height }
  const all: At[] = []
  const walk = (els: CanvasElement[], ox: number, oy: number) => {
    for (const el of els) {
      if (el.type === 'text' && !el.hidden && !el.field && words(el))
        all.push({ el, x: ox + el.x, y: oy + el.y })
      else if (el.type === 'group') walk(el.children, ox + el.x, oy + el.y)
    }
  }
  walk(page.elements, 0, 0)
  const originals = all.filter((t) => roled(t.el))
  const copies = new Map<TextElement, TextElement>()
  for (const c of all) {
    if (roled(c.el)) continue
    let best: At | undefined
    let distance = Infinity
    for (const o of originals) {
      if (words(o.el) !== words(c.el) || !onTop(o, c, area)) continue
      const d = Math.hypot(o.x - c.x, o.y - c.y)
      if (d < distance) [best, distance] = [o, d]
    }
    if (best) copies.set(c.el, best.el)
  }
  return copies
}
