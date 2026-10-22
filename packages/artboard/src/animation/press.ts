// SPDX-License-Identifier: Apache-2.0
// A press presses the whole button (docs/spec/motion.md, 9.18): a button is usually a shape
// with a label and an icon drawn over it as elements of their own, so a `tap-press` on any of
// them presses all of them, about the button's centre.
import type { CanvasElement, Page } from '../types'

/** decorations that are never a button: the page's ground, its texture, its border */
const NOT_BUTTONS = new Set(['ground', 'texture', 'border'])

/** can `b` be the button of what is drawn over it */
const canHold = (b: CanvasElement, area: number) =>
  !b.hidden &&
  b.type !== 'text' &&
  b.type !== 'line' &&
  !(b.deco && NOT_BUTTONS.has(b.deco)) &&
  b.width * b.height <= area / 2

/** `b`'s box holds `e`'s, within 1 px */
const holds = (b: CanvasElement, e: CanvasElement) =>
  b.x <= e.x + 1 &&
  b.y <= e.y + 1 &&
  b.x + b.width >= e.x + e.width - 1 &&
  b.y + b.height >= e.y + e.height - 1

/** a button and what presses with it: itself first, then the rest in the list's order */
export interface PressGroup {
  root: CanvasElement
  members: CanvasElement[]
}

/**
 * The press groups of a page with these pressed elements (ids). In each list (the page's,
 * a group's children), an element's button is the smallest element under it (earlier in
 * the list) that can hold it; the root of a pressed text is its button, any other pressed
 * element is its own root; a root presses with every element whose buttons lead to it
 * without passing another root. Only groups of two or more are returned.
 */
export function pressGroups(page: Page, pressed: ReadonlySet<string>, area: number): PressGroup[] {
  const out: PressGroup[] = []
  const visit = (els: readonly CanvasElement[]) => {
    const button = new Map<CanvasElement, CanvasElement>()
    els.forEach((e, i) => {
      let best: CanvasElement | undefined
      for (let j = 0; j < i; j++) {
        const b = els[j]!
        if (
          canHold(b, area) &&
          holds(b, e) &&
          (!best || b.width * b.height < best.width * best.height)
        )
          best = b
      }
      if (best) button.set(e, best)
    })
    const roots = new Set<CanvasElement>()
    for (const e of els)
      if (pressed.has(e.id) && !e.hidden) roots.add(e.type === 'text' ? (button.get(e) ?? e) : e)
    for (const root of roots) {
      const members = [root]
      for (const e of els) {
        if (e === root || roots.has(e) || e.hidden) continue
        let up = button.get(e)
        while (up && !roots.has(up)) up = button.get(up)
        if (up === root) members.push(e)
      }
      if (members.length > 1) out.push({ root, members })
    }
    for (const e of els) if (e.type === 'group') visit(e.children)
  }
  visit(page.elements)
  return out
}

/**
 * Where a member turns about so it presses with its root: the root's centre in the
 * member's own box (px), or nothing for the root itself and for a turned member (whose
 * own rotation would move with its origin).
 */
export function pressOrigin(root: CanvasElement, el: CanvasElement): string | undefined {
  if (el === root || el.rotation) return undefined
  const r = (n: number) => Math.round(n * 100) / 100
  return `${r(root.x + root.width / 2 - el.x)}px ${r(root.y + root.height / 2 - el.y)}px`
}
