// SPDX-License-Identifier: Apache-2.0
// A timeline drag (docs/spec/video.md, 3): the pointer captured by the handle, moves
// throttled to one per frame, the whole drag one undo step of the editor.
import { editor } from '../../store/editorStore.svelte'
import { timeline } from './state.svelte'

interface DragOptions {
  /** the pointer moved `dx` px since it went down (once a frame at most); a returned time
   *  (ms on the video's clock) is shown beside the pointer until the drag ends */
  move(dx: number, e: PointerEvent): number | void
  /** the pointer was released; `moved`: it went past the threshold (else it was a click) */
  end?(moved: boolean, e: PointerEvent): void
  /** px the pointer must move before the drag starts (a smaller move is a click) */
  threshold?: number
  /** the threshold counts a vertical move too (a box drag); else only a horizontal one */
  both?: boolean
  /** the drag changes the document: one undo step (default) */
  edits?: boolean
}

/** Space on a button, or on a block or edge reached with the keyboard, is its own; a block
 *  focused by a press (`drag`) leaves Space to Play */
export function activates(target: EventTarget | null): boolean {
  const el = target as Element | null
  if (el?.closest?.('button')) return true
  if (!el?.closest?.('[role="button"],[role="slider"]')) return false
  try {
    return el.matches(':focus-visible')
  } catch {
    return true
  }
}

/** start a drag from a primary-button `pointerdown` on `e.currentTarget` */
export function drag(e: PointerEvent, opts: DragOptions): void {
  if (e.button !== 0) return
  const el = e.currentTarget as HTMLElement
  const x0 = e.clientX
  const y0 = e.clientY
  const threshold = opts.threshold ?? 3
  const edits = opts.edits ?? true
  let moved = false
  let frame = 0
  let last: PointerEvent | null = null
  try {
    el.setPointerCapture(e.pointerId)
  } catch {
    // a synthetic event has no pointer to capture: the listeners still follow it
  }
  const flush = () => {
    frame = 0
    if (!last) return
    const ms = opts.move(last.clientX - x0, last)
    timeline.dragTime = typeof ms === 'number' ? { ms, x: last.clientX, y: last.clientY } : null
  }
  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== e.pointerId) return
    if (!moved) {
      const dy = opts.both ? Math.abs(ev.clientY - y0) : 0
      if (Math.max(Math.abs(ev.clientX - x0), dy) < threshold) return
      moved = true
      if (edits) editor.beginGesture()
    }
    last = ev
    if (!frame) frame = requestAnimationFrame(flush)
  }
  const onUp = (ev: PointerEvent) => {
    if (ev.pointerId !== e.pointerId) return
    el.removeEventListener('pointermove', onMove)
    el.removeEventListener('pointerup', onUp)
    el.removeEventListener('pointercancel', onUp)
    if (frame) cancelAnimationFrame(frame)
    if (moved) flush()
    timeline.dragTime = null
    if (moved && edits) editor.endGesture()
    opts.end?.(moved, ev)
  }
  el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerup', onUp)
  el.addEventListener('pointercancel', onUp)
  // the default action is stopped (no text selection, no native drag), and with it the
  // focus a press gives: the pressed block (or the block of a pressed edge) takes it, so
  // Delete and the arrow keys act on it, not on the canvas selection
  el.closest<HTMLElement>('[tabindex]')?.focus({ preventScroll: true })
  e.preventDefault()
}
