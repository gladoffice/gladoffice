// SPDX-License-Identifier: Apache-2.0
// Long work written as a generator that yields between small steps: run in slices on a page,
// or at once where nothing waits (docs/spec/quality.md, Long tasks yield).

/** milliseconds of work between two returns to the event loop: below a frame */
const SLICE_MS = 12

/**
 * Resolves in a new task. A timer would do, but browsers hold nested timers back 4 ms
 * each, and long work yields hundreds of times.
 */
const nextTask = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })

/**
 * runs `steps` to the end in slices, each in a new task; an aborted `signal` stops it, and
 * the steps' `finally` blocks run
 */
export async function inSlices<T>(steps: Generator<void, T>, signal?: AbortSignal): Promise<T> {
  for (;;) {
    await nextTask()
    if (signal?.aborted) {
      steps.return(undefined as T)
      throw signal.reason
    }
    const end = performance.now() + SLICE_MS
    for (let step = steps.next(); ; step = steps.next()) {
      if (step.done) return step.value
      if (performance.now() >= end) break
    }
  }
}

/** runs `steps` to the end at once */
export function atOnce<T>(steps: Generator<void, T>): T {
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}
