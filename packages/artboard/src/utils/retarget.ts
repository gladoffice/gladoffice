// SPDX-License-Identifier: Apache-2.0
import type { CanvasElement, ElementAnimation, Page } from '../types'

/** references to the group (effects following it, page links to it) move to `to`, the effects
 * a click on it starts to `clicked` (copies) */
export function retarget(page: Page, from: string, to: string, clicked: string) {
  const fix = (els: CanvasElement[]): CanvasElement[] => {
    let changed = false
    const next = els.map((el) => {
      let out = el
      const swap = (a: ElementAnimation): ElementAnimation =>
        a.sync === from || a.clickOn === from
          ? {
              ...a,
              ...(a.sync === from && { sync: to }),
              ...(a.clickOn === from && { clickOn: clicked }),
            }
          : a
      if (el.animation && swap(el.animation) !== el.animation)
        out = { ...out, animation: swap(el.animation) } as CanvasElement
      if (el.animations?.some((a) => swap(a) !== a))
        out = { ...out, animations: el.animations.map(swap) } as CanvasElement
      if (el.link && 'page' in el.link && el.link.element === from)
        out = { ...out, link: { ...el.link, element: to } } as CanvasElement
      if (out.type === 'group') {
        const kids = fix(out.children)
        if (kids !== out.children) out = { ...out, children: kids }
      }
      if (out !== el) changed = true
      return out
    })
    return changed ? next : els
  }
  const elements = fix(page.elements)
  if (elements !== page.elements) page.elements = elements
  for (const bp of ['tablet', 'phone'] as const)
    if (page.responsive?.[bp]?.ctaBar === from)
      page.responsive = { ...page.responsive, [bp]: { ...page.responsive[bp], ctaBar: to } }
}
