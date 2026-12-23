// SPDX-License-Identifier: Apache-2.0
// Breaking up long tasks: one copy for every editor (docs/spec/quality.md, Web platform).

type Scheduler = { yield?: () => Promise<void> }

/**
 * Resolves in a new task. A timer would do, but browsers hold nested timers back 4 ms
 * each, and a hidden tab's to about one a second; long work yields hundreds of times.
 */
export const nextTask = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })

/**
 * Give the main thread back between chunks of long work, so input and painting run in
 * between: `scheduler.yield()` where the browser has it (the work then resumes ahead of
 * other queued tasks), else a new task. Not for waits on messages from a worker or another
 * frame: those are ordinary tasks, which a yielded continuation may run ahead of.
 */
export function yieldToMain(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: Scheduler }).scheduler
  if (typeof scheduler?.yield === 'function') return scheduler.yield()
  return nextTask()
}

/**
 * Resolves once the next frame has painted: a long action sets its busy state or progress,
 * awaits this, then starts its heavy work, so the feedback shows at once (docs/spec/shell.md,
 * Long actions give immediate, visible progress). A page that paints no frames (hidden)
 * goes on after 100 ms.
 */
export function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      clearTimeout(fallback)
      resolve()
    }
    const fallback = setTimeout(done, 100)
    if (typeof requestAnimationFrame !== 'function') return done()
    // the frame callback runs before that frame paints; the task after it runs after
    requestAnimationFrame(() => setTimeout(done, 0))
  })
}
