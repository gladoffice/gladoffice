// SPDX-License-Identifier: Apache-2.0
import type { WorkerLike } from '@gladoffice/platform/timed-worker'

export const canUseGladWorker = () =>
  typeof Worker !== 'undefined' && typeof document !== 'undefined'

let warmed: WorkerLike | null = null

export function createGladWorker(): WorkerLike | null {
  if (warmed) {
    const worker = warmed
    warmed = null
    worker.onmessage = null
    worker.onerror = null
    return worker
  }
  return canUseGladWorker()
    ? new Worker(new URL('./glad.worker.ts', import.meta.url), { type: 'module' })
    : null
}

export function warmGladWorker(): void {
  if (warmed) return
  const worker = createGladWorker()
  if (!worker) return
  warmed = worker
  worker.onmessage = ({ data }: MessageEvent<{ ready: true }>) => {
    if (data.ready === true) worker.loaded = true
  }
  worker.onerror = (event) => {
    event.preventDefault()
    worker.terminate()
    warmed = null
  }
}
