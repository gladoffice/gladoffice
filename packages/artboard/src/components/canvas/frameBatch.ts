// SPDX-License-Identifier: Apache-2.0
// Batching for the live canvas's measurements (docs/spec/editors.md, Canvas performance).
// Every text box measures itself; one frame callback runs all of them, so their reads come
// before any write, and the heights they report land in the document as one change.

const queued = new Set<() => void>()
let frame = 0

/** runs `fn` in the next frame, together with every other `fn` queued for it; returns a cancel */
export function nextFrame(fn: () => void): () => void {
  queued.add(fn)
  if (!frame) {
    const run = () => {
      frame = 0
      const due = [...queued]
      queued.clear()
      for (const f of due) f()
    }
    frame =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(run)
        : (setTimeout(run, 16) as unknown as number)
  }
  return () => {
    queued.delete(fn)
  }
}

/**
 * Collects values by key and hands them over once, after the current task's synchronous work
 * (a microtask; `nextFrame` for reports that arrive in separate tasks, as pictures loading):
 * the heights every text box reports in one render or one frame become one write instead of
 * one per box.
 */
export function batcher<T>(
  flush: (values: Map<string, T>) => void,
  schedule: (run: () => void) => unknown = queueMicrotask,
): (key: string, value: T) => void {
  let pending: Map<string, T> | null = null
  return (key, value) => {
    if (!pending) {
      const values = (pending = new Map())
      schedule(() => {
        pending = null
        flush(values)
      })
    }
    pending.set(key, value)
  }
}

/** a piece of idle work: true while it has more to do in a later idle period */
type IdleStep = (deadline?: IdleDeadline) => boolean
const idle: IdleStep[] = []
let idleQueued = false

/**
 * Runs `step` in idle periods until it answers false, before any idle work queued after it:
 * long work done in short slices (a thumbnail drawn a few elements at a time). Each call
 * gets the period's deadline (none where the browser has no idle callbacks). Returns a
 * cancel.
 */
export function whenIdleSlices(step: IdleStep): () => void {
  idle.push(step)
  const schedule = () => {
    idleQueued = true
    const run = (deadline?: IdleDeadline) => {
      idleQueued = false
      const step = idle[0]
      // a step with more to do stays first: it goes on in the next idle period
      if (step && !step(deadline) && idle[0] === step) idle.shift()
      if (idle.length) schedule()
    }
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1000 })
    else setTimeout(run, 30)
  }
  if (!idleQueued) schedule()
  return () => {
    const at = idle.indexOf(step)
    if (at >= 0) idle.splice(at, 1)
  }
}

/**
 * Runs `fn` when the page is idle, one queued function per idle period, in order (at the
 * latest after a second): the editor's thumbnails draw after the canvas, one by one, without
 * holding the canvas up. Returns a cancel.
 */
export function whenIdle(fn: () => void): () => void {
  return whenIdleSlices(() => {
    fn()
    return false
  })
}
