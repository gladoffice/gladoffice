import { useRef } from 'react'

export interface DragHandlers {
  /** called once when movement exceeds the threshold */
  onStart?: (e: PointerEvent) => void
  onMove: (dx: number, dy: number, e: PointerEvent) => void
  /** moved=false means it was just a click */
  onEnd?: (moved: boolean, e: PointerEvent) => void
  threshold?: number
}

/** cleanups of drags in flight — a second finger (pinch) cancels them */
const activeDrags = new Set<() => void>()

/** End every drag in progress now (their onEnd still runs, so gestures close). */
export function cancelAllDrags() {
  for (const cancel of [...activeDrags]) cancel()
}

/**
 * Returns a pointerdown handler that tracks a drag on window. Deltas are in
 * client px from the drag origin. Touch/pen/mouse via pointer events.
 */
export function startDrag(downEvent: { clientX: number; clientY: number }, h: DragHandlers) {
  const startX = downEvent.clientX
  const startY = downEvent.clientY
  const threshold = h.threshold ?? 3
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
    if (last) h.onEnd?.(started, last)
    else if (started) h.onEnd?.(started, new PointerEvent('pointercancel'))
  }
  activeDrags.add(cancel)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
}

/** Stable callback ref helper for drag handlers built in render */
export function useLatest<T>(value: T) {
  const ref = useRef(value)
  ref.current = value
  return ref
}
