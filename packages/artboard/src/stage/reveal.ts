// SPDX-License-Identifier: Apache-2.0
/**
 * Zoom reveal (docs/spec/slides-stage.md, 11.3): a stop's content fades in as the camera comes
 * to it, by the camera's place (the driver), never by a clock. Pure and Node-safe.
 */
import type { CanvasElement, GroupElement, Page } from '../types'
import type { Track } from './track'

/** whole within this many moves of the stop… */
export const REVEAL_NEAR = 0.1
/** …gone from this many */
export const REVEAL_FAR = 0.5

const smoothstep = (lo: number, hi: number, v: number) => {
  const x = Math.min(1, Math.max(0, (v - lo) / (hi - lo)))
  return x * x * (3 - 2 * x)
}

/** whether stop i reveals its content */
export const stopReveals = (track: Track, i: number): boolean =>
  track.stops[i]?.stop.reveal === true

/**
 * How much of stop i's revealing content shows at driver t, 0–1 (1 for a stop that does not
 * reveal). On a jump view the distance is measured on the jump: the leaving stop by the jump's
 * progress, the arriving one by what is left of it, a stop between is far.
 */
export function revealAt(track: Track, t: number, i: number): number {
  if (!stopReveals(track, i)) return 1
  let d = Math.abs(t - i)
  const jump = track.jump
  if (jump && jump.from !== jump.to) {
    const p = (t - jump.from) / (jump.to - jump.from)
    if (p > 0 && p < 1) d = i === jump.from ? p : i === jump.to ? 1 - p : Infinity
  }
  return 1 - smoothstep(REVEAL_NEAR, REVEAL_FAR, d)
}

const STAYING_ROLES = new Set(['title', 'heading'])
const STAYING_PLACEHOLDERS = new Set(['title', 'heading', 'heading2'])

/** whether an element stays visible on a revealing stop: its own `reveal`, else a title or heading */
export function staysVisible(el: CanvasElement): boolean {
  if (el.reveal !== undefined) return !el.reveal
  if (el.role && STAYING_ROLES.has(el.role)) return true
  const placeholder = el.type === 'text' ? el.placeholder : undefined
  return !!placeholder && STAYING_PLACEHOLDERS.has(placeholder)
}

/** a group with no reveal of its own that holds something that stays */
const opens = (el: CanvasElement): el is GroupElement =>
  el.type === 'group' &&
  el.reveal === undefined &&
  el.children.some((c) => staysVisible(c) || opens(c))

/** the elements that fade, looking through groups that open */
export function revealing(els: readonly CanvasElement[]): CanvasElement[] {
  return els.flatMap((el) => (staysVisible(el) ? [] : opens(el) ? revealing(el.children) : [el]))
}

/** the page with its revealing elements at `r` of their own opacity */
export function revealPage(page: Page, r: number): Page {
  if (r >= 1) return page
  const fading = new Set(revealing(page.elements))
  const fade = (el: CanvasElement): CanvasElement => {
    if (fading.has(el)) return { ...el, opacity: (el.opacity ?? 1) * r }
    if (el.type === 'group' && !staysVisible(el)) return { ...el, children: el.children.map(fade) }
    return el
  }
  return { ...page, elements: page.elements.map(fade) }
}
