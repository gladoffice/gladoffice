// SPDX-License-Identifier: Apache-2.0
// The mouse wheel in a slide show (docs/spec/editors/design-slide-tools.md, Slide show tools,
// Mouse wheel): one step per wheel gesture, as PowerPoint, for Present, the presenter view and
// the audience window. A step is `next` or `previous`, the keys' own moves (`showMove`), so each
// host runs it through the same actions as the keyboard. (`@gladoffice/ui`'s `createWheelPager`
// flips once per notch for the document zoom; a show wants one step for a whole spin.)
import { isEditableTarget } from '@gladoffice/ui/editable-target'

/** the vertical delta, in px, a gesture must add up to before it steps */
const THRESHOLD = 40
/** a gesture ends once the wheel has been quiet this long (ms) */
const QUIET_MS = 250
/** px per `deltaMode` unit: pixels, lines, pages */
const UNIT = [1, 16, 800]

type Wheel = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey' | 'target'>

/** whether the element under the wheel, or a scroller above it up to `stop`, can scroll that way */
function scrollsFurther(target: EventTarget | null, stop: Element, down: boolean): boolean {
  // a node of another window (the audience's) is not `instanceof` this window's Element
  let el = (target as Node | null)?.nodeType === 1 ? (target as Element) : null
  for (; el; el = el.parentElement) {
    const view = el.ownerDocument.defaultView
    const overflow = view ? view.getComputedStyle(el).overflowY : ''
    const room = el.scrollHeight - el.clientHeight
    if ((overflow === 'auto' || overflow === 'scroll') && room > 1) {
      if (down ? el.scrollTop < room - 1 : el.scrollTop > 0) return true
    }
    if (el === stop) break
  }
  return false
}

export class ShowWheel {
  /**
   * `now` is the host window's clock: an event's own `timeStamp` counts from its window's start,
   * and the presenter view takes events from two windows
   */
  #now: () => number
  constructor(now: () => number = () => performance.now()) {
    this.#now = now
  }
  /** the vertical delta of this gesture so far (px) */
  #sum = 0
  /** when the last wheel event came */
  #last = -Infinity
  /** this gesture has stepped, or the page is scrolling: the rest of it does nothing */
  #spent = false

  /**
   * The step a wheel event makes: `next` for wheel down, `previous` for up, null for none. It
   * is null for a horizontal wheel and for Ctrl/⌘+wheel (the zoom), while the gesture that
   * stepped goes on, while a page or pane under the wheel (up to `stop`) can still scroll
   * that way, and over a field. A gesture ends when the wheel has been quiet 250 ms, so a
   * page that was scrolling to its edge steps only after a pause.
   */
  step(e: Wheel, stop: Element): 'next' | 'previous' | null {
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return null
    if (isEditableTarget(e.target)) return null
    const now = this.#now()
    if (now - this.#last >= QUIET_MS) {
      this.#sum = 0
      this.#spent = false
    }
    this.#last = now
    if (scrollsFurther(e.target, stop, e.deltaY > 0)) {
      this.#spent = true
      return null
    }
    if (this.#spent) return null
    const delta = e.deltaY * (UNIT[e.deltaMode] ?? 1)
    // turning the wheel round starts the sum again
    this.#sum = Math.sign(this.#sum) === Math.sign(delta) ? this.#sum + delta : delta
    if (Math.abs(this.#sum) < THRESHOLD) return null
    this.#spent = true
    return delta > 0 ? 'next' : 'previous'
  }
}
