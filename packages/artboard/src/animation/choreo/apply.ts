// SPDX-License-Identifier: Apache-2.0
// Page times spaced apart, family easings, and a plan written into the pages
// (docs/spec/motion.md, 4.18 and 7.10).
import type { CanvasElement, DocMotion, ElementAnimation, Page } from '../../types'
import { type Resolved, ROWS } from './effects'
import type { ChoreoPlan } from './types'

/**
 * Page times whose neighbours differ by 300 ms at least (4.18): of two too close, the
 * page with more words (the later one on a tie) becomes 300 longer than the other, until
 * no pair is too close. Pages without a time are left out.
 */
export function spaced(
  times: (number | null | undefined)[],
  words: number[],
): (number | null | undefined)[] {
  const out = [...times]
  for (let pass = 0; pass < out.length * 2; pass++) {
    let changed = false
    for (let i = 1; i < out.length; i++) {
      const a = out[i - 1]
      const b = out[i]
      if (!a || !b || Math.abs(a - b) >= 300) continue
      const later = words[i]! >= words[i - 1]!
      if (later) out[i] = Math.min(60000, a + 300)
      else out[i - 1] = Math.min(60000, b + 300)
      changed = true
    }
    if (!changed) break
  }
  return out
}

/** a family easing (stop-motion on twos) for personality entrances; a spec's own wins */
export function easingFor(r: Resolved, family: string | undefined): string | undefined {
  if (r.easing) return r.easing
  if (!family) return undefined
  const row = ROWS[r.intended]
  if (!row || row.kind !== 'entrance') return undefined
  if (['rise', 'fade', 'count-up', 'text-rise', 'text-blur', 'typewriter'].includes(r.intended))
    return undefined
  return family
}

/** a plan written into the pages (the editor, the tests): a new document, the input as it is */
/**
 * An element's planned effects as written (7.10): an entrance first as `animation`, a
 * loop, hover or scroll effect in `animations` (so an element with only a hover has no
 * `animation`). Files written otherwise still read: readers take both (`effectsOf`).
 */
export function splitEffects(list: readonly ElementAnimation[]): {
  animation?: ElementAnimation
  animations: ElementAnimation[]
} {
  const first = list[0]
  return first && (first.trigger === 'auto' || first.trigger === 'click')
    ? { animation: first, animations: list.slice(1) }
    : { animations: [...list] }
}

export function applyPlan<D extends { pages: Page[]; motion?: DocMotion }>(
  doc: D,
  plan: ChoreoPlan,
): D {
  if (plan.skip) return doc
  const pages = doc.pages.map((page, i) => {
    const pg = plan.pages.find((p) => p.index === i)
    if (!pg) return page
    const set = (els: CanvasElement[]): CanvasElement[] =>
      els.map((el) => {
        const list = pg.elements.get(el.id)
        let next = el as CanvasElement & {
          animation?: ElementAnimation
          animations?: ElementAnimation[]
        }
        if (list || pg.cleared.includes(el.id)) {
          const { animation, animations, ...rest } = next
          void animation
          void animations
          next = rest as typeof next
        }
        if (list?.length) {
          const { animation, animations } = splitEffects(list)
          if (animation) next = { ...next, animation }
          if (animations.length) next = { ...next, animations }
        }
        const d = pg.depth.get(el.id)
        if (d !== undefined) next = { ...next, depth: d }
        const link = pg.links?.get(el.id)
        if (link && !next.link) next = { ...next, link }
        return next.type === 'group' ? { ...next, children: set(next.children) } : next
      })
    const out: Page = { ...page, elements: set(page.elements) }
    if (pg.transition === null) delete out.transition
    else if (pg.transition) out.transition = pg.transition
    if (pg.advanceAfter === null) delete out.advanceAfter
    else if (pg.advanceAfter !== undefined) out.advanceAfter = pg.advanceAfter
    if (pg.camera === null) delete out.camera
    else if (pg.camera) out.camera = pg.camera
    return out
  })
  return { ...doc, pages, motion: { ...doc.motion, ...plan.motion } }
}
