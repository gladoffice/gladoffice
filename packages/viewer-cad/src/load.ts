// SPDX-License-Identifier: Apache-2.0
/**
 * Reading a DXF file for the view in a worker (docs/spec/viewers.md, CAD drawing ›
 * Limits), with a time limit; inline where there is no worker (tests).
 */
import { createTimedWorker, WorkerTimeoutError } from '@gladoffice/platform/timed-worker'
import { parseForView, type LoadResult } from './load-job'
import { LIMITS } from './parse'

const TIMEOUT_MS = 60_000

const worker = createTimedWorker<Uint8Array, LoadResult>({
  create: () =>
    typeof Worker === 'undefined'
      ? null
      : new Worker(new URL('./parse-worker.ts', import.meta.url), { type: 'module' }),
  inline: parseForView,
})

export async function loadDrawing(bytes: Uint8Array): Promise<LoadResult> {
  // refused before anything is copied to the worker
  if (bytes.length > LIMITS.maxBytes) return { error: 'too-large' }
  try {
    return await worker.run(bytes, TIMEOUT_MS)
  } catch (error) {
    if (error instanceof WorkerTimeoutError) return { error: 'too-large' }
    return { error: 'unreadable' }
  }
}
