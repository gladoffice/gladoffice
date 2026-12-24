// SPDX-License-Identifier: Apache-2.0
// Long work written as a generator that yields between small steps: run in slices on a page,
// or at once where nothing waits (docs/spec/quality.md, Long tasks yield).

import { nextTask } from './yield-to-main'

/** milliseconds of work between two returns to the event loop: below a frame */
const SLICE_MS = 12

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
