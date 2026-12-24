// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
interface DragHandlers {
  /** called once when movement exceeds the threshold */
  onStart?: (e: PointerEvent) => void
  onMove: (dx: number, dy: number, e: PointerEvent) => void
  /** moved=false means it was just a click */
  onEnd?: (moved: boolean, e: PointerEvent) => void
  /** px before the drag starts (3; 0: at once); a finger's is at least 10, as it shakes */
  threshold?: number
}

/** cleanups of drags in flight — a second finger (pinch) cancels them */
const activeDrags = new Set<() => void>()

/** End every drag in progress now (their onEnd still runs, so gestures close). */
export function cancelAllDrags() {
  for (const cancel of [...activeDrags]) cancel()
}

/**
 * Track a drag on window from a pointerdown. Deltas are in
 * client px from the drag origin. Touch/pen/mouse via pointer events.
 */
export function startDrag(
  downEvent: { clientX: number; clientY: number; pointerType?: string },
  h: DragHandlers,
) {
  const startX = downEvent.clientX
  const startY = downEvent.clientY
  const finger = downEvent.pointerType === 'touch' && h.threshold !== 0
  const threshold = finger ? 10 : (h.threshold ?? 3)
  let started = false
  let last: PointerEvent | null = null

  const move = (e: PointerEvent) => {
    last = e
    const dx = e.clientX - startX
    const dy = e.clientY - startY
    if (!started) {
      if (Math.abs(dx) < threshold && Math.abs(dy) < threshold) return
      started = true
      h.onStart?.(e)
    }
    h.onMove(dx, dy, e)
  }
  const detach = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    activeDrags.delete(cancel)
  }
  const up = (e: PointerEvent) => {
    detach()
    h.onEnd?.(started, e)
  }
  const cancel = () => {
    detach()
    // always: a caller may have opened a gesture at pointerdown
    h.onEnd?.(started, last ?? new PointerEvent('pointercancel'))
  }
  activeDrags.add(cancel)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
}
