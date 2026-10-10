// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { effectsOf, nextOrder } from './effects'

/**
 * Gives a page a tasteful entrance: the biggest text flies up first, then everything
 * else fades / zooms in top to bottom, 120 ms apart. Elements that already have an
 * animation keep it; full-page backgrounds and hidden elements stay still.
 * Returns a new page (the input is not changed).
 */
export function autoAnimate(page: Page, size: { width: number; height: number }): Page {
  const area = size.width * size.height
  const candidates = page.elements.filter(
    (el) =>
      !effectsOf(el).length &&
      !el.hidden &&
      !(el.type !== 'text' && el.width * el.height >= area * 0.9),
  )
  if (candidates.length === 0) return page

  const texts = candidates.filter((el) => el.type === 'text')
  const title = texts.reduce<CanvasElement | null>(
    (best, el) =>
      el.type === 'text' && (!best || (best.type === 'text' && el.fontSize > best.fontSize))
        ? el
        : best,
    null,
  )
  const rest = candidates.filter((el) => el !== title).sort((a, b) => a.y - b.y || a.x - b.x)
  const ordered = title ? [title, ...rest] : rest

  const base = nextOrder(page.elements)
  const planned = new Map<string, ElementAnimation>()
  ordered.forEach((el, i) => {
    const [effect, duration] =
      el === title
        ? (['fly-up', 600] as const)
        : el.type === 'text'
          ? (['fade', 500] as const)
          : el.type === 'image'
            ? (['zoom', 700] as const)
            : (['fade', 400] as const)
    planned.set(el.id, {
      effect,
      duration,
      delay: i === 0 ? 0 : 120,
      trigger: 'auto',
      order: base + i,
    })
  })

  return {
    ...page,
    elements: page.elements.map((el) => {
      const animation = planned.get(el.id)
      return animation ? { ...el, animation } : el
    }),
  }
}
