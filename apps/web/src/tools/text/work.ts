// SPDX-License-Identifier: Apache-2.0
// Counting, changing and comparing off the page: a megabyte takes up to a second or more, and
// the field stays free to type in (docs/spec/tools.md, Text).
import { createTimedWorker } from '@gladoffice/platform/timed-worker'
import type { TextJob, TextResult } from './job'

const LIMIT_MS = 60_000

export function textWork() {
  const worker = createTimedWorker<TextJob, unknown>({
    create: () =>
      typeof Worker === 'undefined'
        ? null
        : new Worker(new URL('./text.worker.ts', import.meta.url), { type: 'module' }),
    inline: async (job) => (await import('./job')).runTextJob(job),
  })
  return {
    run: <K extends TextJob[0]>(...job: Extract<TextJob, [K, ...unknown[]]>) =>
      worker.run(job, LIMIT_MS) as Promise<TextResult<K>>,
    dispose: () => worker.dispose(),
  }
}
export type TextWork = ReturnType<typeof textWork>

/**
 * Keeps a result up with what it is made of: one run at a time, and after it the newest state,
 * never the ones passed over while it ran.
 */
export function latest<T>(run: (value: T) => Promise<void>): (value: T) => Promise<void> {
  let waiting: { value: T } | undefined
  let running: Promise<void> | undefined
  const all = async () => {
    while (waiting) {
      const { value } = waiting
      waiting = undefined
      await run(value)
    }
  }
  return (value) => {
    waiting = { value }
    return (running ??= all().finally(() => (running = undefined)))
  }
}
