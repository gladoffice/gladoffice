// SPDX-License-Identifier: Apache-2.0
/**
 * The notes of a take, heard in a Worker (hum-worker.ts); aborting `signal` stops it. With no
 * Worker (unit tests) the analysis runs here, loaded only then.
 */
import type { HumNote } from '@gladoffice/music-core/hum'
import { runWorkerTask, untilAborted } from '@gladoffice/platform/worker-task'

export async function hearTake(
  samples: Float32Array,
  sampleRate: number,
  signal?: AbortSignal,
): Promise<HumNote[]> {
  if (typeof Worker === 'undefined') {
    const { hearHum } = await import('@gladoffice/music-core/hum-hear')
    return untilAborted(Promise.resolve(hearHum(samples, sampleRate).notes), signal)
  }
  const worker = new Worker(new URL('./hum-worker.ts', import.meta.url), { type: 'module' })
  const answer = await runWorkerTask<{ notes: HumNote[] }>(
    worker,
    { samples, sampleRate },
    { signal, transfer: [samples.buffer], failure: 'The melody analysis failed.' },
  )
  return answer.notes
}
