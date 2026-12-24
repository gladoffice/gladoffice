// SPDX-License-Identifier: Apache-2.0
// Idle time and input rest: background work that would hitch typing or a drag waits for
// them (docs/spec/quality.md, Recovery copies).

/** Input rests after this long with no key pressed and no pointer held down. */
const INPUT_REST_MS = 3000

/** Run `callback` in idle time, at the latest after `timeout` ms. */
export function scheduleIdle(callback: () => void, timeout = 6000): void {
  if ('requestIdleCallback' in window) window.requestIdleCallback(callback, { timeout })
  // Safari: a short yield (an idle period's length), not seconds before every file; a
  // timer, not a frame, so a hidden tab keeps going
  else globalThis.setTimeout(callback, 50)
}

let resting = true
let restTimer: ReturnType<typeof setTimeout> | undefined
/** each watched window's pointers held down, while it has any */
const holding = new Set<Set<number>>()
let waiters: (() => void)[] = []

function rest(): void {
  // a held pointer keeps input going; its release starts the wait again
  if (holding.size) return
  resting = true
  const run = waiters
  waiters = []
  for (const waiter of run) waiter()
}

/** Input happened (a key, a press or release, an edit an editor reported): the wait starts again. */
export function noteInput(): void {
  resting = false
  clearTimeout(restTimer)
  restTimer = setTimeout(rest, INPUT_REST_MS)
}

/**
 * Count keys and held pointers on `target` (the shell's window, a same-origin editor frame's
 * window) as input. A window that loses focus or goes away ends its held pointers, since
 * their release may never reach it. `touched`: a press or typing, which may have begun an edit the
 * editor reports only once it ends.
 */
export function watchInput(target: EventTarget, touched?: () => void): void {
  const down = new Set<number>()
  const options = { capture: true, passive: true }
  const release = (event: Event) => {
    down.delete((event as PointerEvent).pointerId)
    if (!down.size) holding.delete(down)
    noteInput()
  }
  const releaseAll = () => {
    if (!down.size) return
    down.clear()
    holding.delete(down)
    noteInput()
  }
  if (touched)
    for (const type of ['pointerdown', 'input']) target.addEventListener(type, touched, options)
  target.addEventListener('keydown', noteInput, options)
  target.addEventListener(
    'pointerdown',
    (event) => {
      down.add((event as PointerEvent).pointerId)
      holding.add(down)
      noteInput()
    },
    options,
  )
  target.addEventListener('pointerup', release, options)
  target.addEventListener('pointercancel', release, options)
  // the window's own blur, not an element's inside it (a press moves focus)
  target.addEventListener('blur', (event) => {
    if (event.target === target) releaseAll()
  })
  target.addEventListener('pagehide', releaseAll, options)
}

/** Resolves once input rests, or after `maxWaitMs` of input that never rests. */
export function whenInputRests(maxWaitMs: number): Promise<void> {
  if (resting) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(limit)
      waiters = waiters.filter((waiter) => waiter !== done)
      resolve()
    }
    const limit = setTimeout(done, maxWaitMs)
    waiters.push(done)
  })
}
