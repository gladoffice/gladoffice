// SPDX-License-Identifier: Apache-2.0
// Breaking up long tasks: one copy for every editor (docs/spec/quality.md, Web platform).

type Scheduler = { yield?: () => Promise<void> }

/**
 * Give the main thread back between chunks of long work, so input and painting run in
 * between: `scheduler.yield()` where the browser has it (the work then resumes ahead of
 * other queued tasks), else a new task. Not for waits on messages from a worker or another
 * frame: those are ordinary tasks, which a yielded continuation may run ahead of.
 */
export function yieldToMain(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: Scheduler }).scheduler
  if (typeof scheduler?.yield === 'function') return scheduler.yield()
  return new Promise((resolve) => setTimeout(resolve, 0))
}
