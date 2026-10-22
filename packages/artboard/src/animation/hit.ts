// SPDX-License-Identifier: Apache-2.0
// The stable hit area of exported pages (docs/spec/motion.md, 9.31): a hover that moves its
// element (a lift, a tilt, a scale) is caught on the element's unmoved box, so the element
// never leaves the pointer, drops back and lifts again. Its own module, carried only by a
// page with such a hover (shells.ts), so the base runtime stays within its budget (1.8).
import type { Step, Timeline } from './timeline'

/**
 * Does a hover step move or scale its element. A press (`tap-press`) is a press, not a
 * hover. Self-contained: serialized into exported HTML with `artboardHit`.
 */
export function movesOnHover(s: Step): boolean {
  return (
    s.effect !== 'tap-press' &&
    (s.kf || []).some(
      (f) =>
        !!(f.x || f.y || f.xp || f.yp || f.rotate || f.rx || f.ry) ||
        !!(f.skew && (f.skew[0] || f.skew[1])) ||
        [f.scale, f.sx, f.sy, f.squash].some((v) => v !== undefined && v !== 1),
    )
  )
}

/**
 * The hooks' binder, given `movesOnHover`: for a hover step that moves its element `n`, an
 * empty stand-in with `n`'s box at rest (its left, top, size, own rotation and z-index) is
 * put just before `n`, so it is drawn under it. The hover holds while the pointer is over
 * `n` or the stand-in and ends when it leaves both; a link's stand-in follows the link.
 * Returns the stand-in, or null when the step does not move (the hooks then bind `n` alone).
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML.
 */
export function artboardHit(moves: (s: Step) => boolean) {
  return (n: HTMLElement, s: Step, go: (on: boolean) => void): HTMLElement | null => {
    if (!moves(s) || !n.parentNode) return null
    const h = document.createElement('div')
    h.setAttribute('aria-hidden', 'true')
    h.setAttribute('data-hover-hit', '')
    const st = n.style
    h.style.position = 'absolute'
    h.style.left = st.left || n.offsetLeft + 'px'
    h.style.top = st.top || n.offsetTop + 'px'
    h.style.width = st.width || n.offsetWidth + 'px'
    h.style.height = st.height || n.offsetHeight + 'px'
    h.style.transform = st.transform
    h.style.zIndex = st.zIndex
    if (n.matches('a[href],[data-href]')) {
      h.style.cursor = 'pointer'
      h.addEventListener('click', () => n.click())
    }
    n.parentNode.insertBefore(h, n)
    // moving between the element and its stand-in neither ends nor restarts the hover
    const inside = (t: EventTarget | null) => !!t && (t === h || n.contains(t as Node))
    for (const t of [n, h]) {
      t.addEventListener('pointerenter', (e) => {
        if (!inside(e.relatedTarget)) go(true)
      })
      t.addEventListener('pointerleave', (e) => {
        if (!inside(e.relatedTarget)) go(false)
      })
    }
    return h
  }
}

/** does a page need the module: one of its hovers moves its element */
export const hitNeeded = (t: Pick<Timeline, 'hover'>) => (t.hover || []).some(movesOnHover)

/** the module's source, for pages that need it; the hooks find it as `motionHit` */
export const HIT_SOURCE = `var motionHit = (${artboardHit.toString()})(${movesOnHover.toString()});`
