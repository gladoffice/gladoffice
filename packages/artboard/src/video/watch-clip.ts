// SPDX-License-Identifier: Apache-2.0
// A screen recording watched (watch-frames.ts) in a worker, or on the page where a worker has
// no canvas.
import { runWorkerTask, untilAborted } from '@gladoffice/platform/worker-task'
import type { Watched } from './clip-zooms'

/** what is seen in `file`; rejects when this browser cannot decode it, and when aborted */
export async function watchClip(
  file: Blob,
  options: { signal?: AbortSignal; progress?: (share: number) => void } = {},
): Promise<Watched> {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    const { watchFrames } = await import('./watch-frames')
    return untilAborted(watchFrames(file, options.progress), options.signal)
  }
  const worker = new Worker(new URL('./watch.worker.ts', import.meta.url), {
    type: 'module',
    name: 'watch-clip',
  })
  return runWorkerTask(worker, file, options)
}
