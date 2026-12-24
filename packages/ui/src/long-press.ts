// SPDX-License-Identifier: Apache-2.0
// A finger held still opens the context menu: a phone has no right click, and Safari on
// iPhone and iPad sends no `contextmenu` for a long press. Android does, and may come first.

const LONG_PRESS = 500

/** follows the press of `down`, if a finger's; `open` runs once it is held. Returns the end. */
export function longPress(down: PointerEvent, open: () => void): () => void {
  if (down.pointerType !== 'touch') return () => {}
  const stop = () => {
    clearTimeout(timer)
    for (const type of ENDS) window.removeEventListener(type, stop, true)
    window.removeEventListener('pointermove', move, true)
  }
  const move = (event: PointerEvent) => {
    if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) >= 10) stop()
  }
  const timer = setTimeout(() => {
    stop()
    open()
  }, LONG_PRESS)
  // the press itself has passed the window already: a further pointerdown is a second finger's
  for (const type of ENDS) window.addEventListener(type, stop, true)
  window.addEventListener('pointermove', move, true)
  return stop
}

const ENDS = ['pointerup', 'pointercancel', 'contextmenu', 'pointerdown'] as const
