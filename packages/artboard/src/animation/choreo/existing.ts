// SPDX-License-Identifier: Apache-2.0
// A template's existing motion and what the choreographer may replace (docs/spec/motion.md,
// 7.8), with the element walks the planner shares.
import type { CanvasElement, DocMotion, Page } from '../../types'
import { autoAnimate } from '../auto'
import { specId, type EffectSpec, type FamilySlots, type Voice } from '../families'
import { CATEGORY_MODES, PLANNED_FROM } from './levels'
import { type EffectRow, rowOf } from './effects'

// ── existing motion (7.8)

/** what a template's motion already is, and what v2 may replace */
export interface ExistingMotion {
  /** element animations auto-animate did not make: the template is skipped */
  handMade: boolean
  /** who made the element animations there are (`v2`: the planner, v2 or v3) */
  by: 'none' | 'v1' | 'v2'
  /** per page: its transition is hand-set and stays */
  keepTransition: boolean[]
  /** per page: its time is its own and stays (unless a time label disagrees) */
  keepTime: boolean[]
}

export interface ChoreoInput {
  id: string
  category: string
  name?: string
  styles?: readonly string[]
  looks?: readonly string[]
  tags?: readonly string[]
  width: number
  height: number
  pages: Page[]
  motion?: DocMotion
  /** the template's colours (a shader background takes them, 7.12) */
  palette?: readonly string[]
}

export const effectsOfEl = (el: CanvasElement) => [
  ...(el.animation ? [el.animation] : []),
  ...(el.animations ?? []),
]
export function walkEls(els: readonly CanvasElement[], fn: (el: CanvasElement) => void) {
  for (const el of els) {
    fn(el)
    if (el.type === 'group') walkEls(el.children, fn)
  }
}
/** a page without element animations (and its time and transition, when asked) */
export function strip(page: Page, all = false): Page {
  const bare = (els: CanvasElement[]): CanvasElement[] =>
    els.map((el) => {
      const { animation, animations, ...rest } = el as CanvasElement & {
        animation?: unknown
        animations?: unknown
      }
      void animation
      void animations
      const out = rest as CanvasElement
      return out.type === 'group' ? { ...out, children: bare(out.children) } : out
    })
  const out: Page = { ...page, elements: bare(page.elements) }
  if (all) {
    delete out.transition
    delete out.advanceAfter
    delete out.camera
  }
  return out
}
export const sizeOf = (t: ChoreoInput, page: Page) => ({
  width: t.width,
  height: page.height ?? t.height,
})
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Who made a template's motion (7.8): v2 when `motion.version` says so; v1 when its
 * element animations are exactly what v1 plans for the page without them; else hand-made.
 * A transition stays when it is hand-set: not v1's, not a uniform placeholder (the same
 * transition and duration on every page), not v2's own.
 */
export function existingMotion(t: ChoreoInput, slots?: FamilySlots, voice?: Voice): ExistingMotion {
  const mode = CATEGORY_MODES[t.category]
  let animated = false
  for (const p of t.pages) walkEls(p.elements, (el) => (animated ||= effectsOfEl(el).length > 0))
  const transitions = t.pages.map((p) => p.transition)
  const uniform =
    transitions.every((tr) => tr) && transitions.every((tr) => same(tr, transitions[0]))
  let by: ExistingMotion['by'] = 'none'
  let v1Pages: Page[] | null = null
  if ((t.motion?.version ?? 0) >= PLANNED_FROM) by = 'v2'
  else if (animated && mode) {
    const bare = t.pages.map((p) => strip(p, true))
    v1Pages = bare.map((p, i) => autoAnimate(p, mode, sizeOf(t, p), i, bare[i - 1]))
    const mine = new Map<string, string>()
    const theirs = new Map<string, string>()
    t.pages.forEach((p, i) =>
      walkEls(p.elements, (el) => {
        if (el.animations?.length) mine.set(`${i}/${el.id}+`, '')
        if (el.animation) mine.set(`${i}/${el.id}`, JSON.stringify(el.animation))
      }),
    )
    v1Pages.forEach((p, i) =>
      walkEls(p.elements, (el) => {
        if (el.animation) theirs.set(`${i}/${el.id}`, JSON.stringify(el.animation))
      }),
    )
    by =
      mine.size === theirs.size && [...mine].every(([k, v]) => theirs.get(k) === v) ? 'v1' : 'none'
  }
  const handMade = animated && by === 'none'
  /** a transition v2 itself could have written: one of the family's, as intended or as a
   * fallback, with the duration v2 gives it (a hand-set one has its own duration) */
  const v2Transition = (i: number) => {
    const tr = transitions[i]
    if (!tr || !slots) return false
    const specs: EffectSpec[] = [
      slots.X,
      slots.X2 ?? 'fade',
      { effect: 'fade', ms: 900 },
      { effect: 'morph', ms: 900 },
      'parallax-push',
      'curtains',
      { effect: 'shared-axis', ms: 300 },
      { effect: 'container-transform', ms: 360 },
      { effect: 'fade-through', ms: 300 },
      { effect: 'fade', ms: 300 },
      ...(voice?.transitions ?? []),
      ...(voice?.section ?? []),
    ]
    return specs.some((spec) => {
      let id: string | undefined = specId(spec)
      const ms = (typeof spec === 'string' ? undefined : spec.ms) ?? rowOf(id, 'transition')?.ms
      for (let hop = 0; id && hop < 4; hop++) {
        if (tr.effect === id && tr.duration === ms) return true
        const fb: EffectRow['fallback'] | undefined = rowOf(id, 'transition')?.fallback
        id = typeof fb === 'string' ? fb : fb?.effect
      }
      return false
    })
  }
  const keepTransition = t.pages.map((p, i) => {
    if (!p.transition) return false
    if (uniform) return false
    if (by === 'v1' && same(p.transition, v1Pages![i]!.transition)) return false
    if (by === 'v2' && v2Transition(i)) return false
    return true
  })
  const keepTime = t.pages.map((p, i) => {
    if (p.advanceAfter === undefined) return false
    // v1's own times are replanned; v2 keeps the times it wrote (a time label still wins)
    return !(by === 'v1' && p.advanceAfter === v1Pages![i]!.advanceAfter)
  })
  return { handMade, by, keepTransition, keepTime }
}
