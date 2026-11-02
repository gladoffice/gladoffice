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

const idle: (() => void)[] = []
let idleQueued = false

/**
 * Runs `fn` when the page is idle, one queued function per idle period, in order (at the
 * latest after a second): the editor's thumbnails draw after the canvas, one by one, without
 * holding the canvas up. Returns a cancel.
 */
export function whenIdle(fn: () => void): () => void {
  idle.push(fn)
  const schedule = () => {
    idleQueued = true
    const run = () => {
      idleQueued = false
      idle.shift()?.()
      if (idle.length) schedule()
    }
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1000 })
    else setTimeout(run, 30)
  }
  if (!idleQueued) schedule()
  return () => {
    const at = idle.indexOf(fn)
    if (at >= 0) idle.splice(at, 1)
  }
}
