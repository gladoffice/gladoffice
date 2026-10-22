// SPDX-License-Identifier: Apache-2.0
// The drag module of exported pages (docs/spec/motion.md, 9.13): a compare
// (slider-reveal) the viewer drags. Its divider follows the pointer or the arrow keys and
// the picture's edge follows it. In an export only when one of its pages has such a step,
// as the scroll module is.
import type { Timeline } from './timeline'

/**
 * Binds the timeline's draggable steps inside `frame`.
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML, so it
 * must not reference anything outside its own body.
 */
export function artboardDrag(
  frame: HTMLElement,
  timeline: Pick<Timeline, 'auto' | 'clicks'>,
): void {
  for (const s of timeline.auto.concat(...timeline.clicks)) {
    if (!s.drag) continue
    const k0 = s.kf && s.kf[0]
    const right = !!(k0 && k0.inset && k0.inset[3] > 0)
    for (const n of Array.prototype.filter.call(
      frame.querySelectorAll('[data-el-id]'),
      (x: HTMLElement) => x.getAttribute('data-el-id') === s.id,
    ) as HTMLElement[]) {
      const handle = n.querySelector('[data-motion-part="handle"]') as HTMLElement | null
      // where the divider is, 0–1 from the left; the picture is whole until it moves
      let v = right ? 0 : 1
      let down = false
      const stop = (x: HTMLElement) => {
        if (x.getAnimations) for (const a of x.getAnimations()) a.cancel()
      }
      const set = (f: number) => {
        v = Math.min(1, Math.max(0, f))
        stop(n)
        const cut = Math.round((right ? v : 1 - v) * 1000) / 10 + '%'
        n.style.clipPath = right ? 'inset(0 0 0 ' + cut + ')' : 'inset(0 ' + cut + ' 0 0)'
        if (handle) {
          stop(handle)
          handle.style.opacity = '1'
          handle.style.translate = v * n.offsetWidth + 'px 0'
        }
        n.setAttribute('aria-valuenow', String(Math.round(v * 100)))
      }
      const at = (e: PointerEvent) => {
        const b = n.getBoundingClientRect()
        set((e.clientX - b.left) / (b.width || 1))
      }
      n.setAttribute('tabindex', '0')
      n.setAttribute('role', 'slider')
      n.setAttribute('aria-valuemin', '0')
      n.setAttribute('aria-valuemax', '100')
      n.setAttribute('aria-valuenow', String(v * 100))
      const name = n.getAttribute('data-name')
      if (name) n.setAttribute('aria-label', name)
      n.style.touchAction = 'pan-y'
      n.style.cursor = 'ew-resize'
      n.addEventListener('pointerenter', () => set(v))
      n.addEventListener('focus', () => set(v))
      n.addEventListener('pointerdown', (e) => {
        down = true
        if (n.setPointerCapture) n.setPointerCapture(e.pointerId)
        at(e)
      })
      n.addEventListener('pointermove', (e) => {
        if (down) at(e)
      })
      for (const end of ['pointerup', 'pointercancel'])
        n.addEventListener(end, () => (down = false))
      n.addEventListener('keydown', (e) => {
        const step = {
          ArrowLeft: -0.05,
          ArrowDown: -0.05,
          ArrowRight: 0.05,
          ArrowUp: 0.05,
          Home: -1,
          End: 1,
        }[e.key]
        if (step === undefined) return
        e.preventDefault()
        set(v + step)
      })
    }
  }
}

/** the drag module's source, embedded in exported HTML when a page uses it */
export const DRAG_SOURCE = `var artboardDrag = ${artboardDrag.toString()};`

/** does a page's timeline have a step the viewer drags */
export const dragNeeded = (t: Pick<Timeline, 'auto' | 'clicks'>) =>
  t.auto.concat(...t.clicks).some((s) => s.drag)
