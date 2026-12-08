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
  {
    signal,
    progress,
    bpm,
  }: { signal?: AbortSignal; progress?: (share: number) => void; bpm?: number } = {},
): Promise<HumNote[]> {
  if (typeof Worker === 'undefined') {
    const { hearHum } = await import('@gladoffice/music-core/hum-hear')
    return untilAborted(Promise.resolve(hearHum(samples, sampleRate, progress, bpm).notes), signal)
  }
  const worker = new Worker(new URL('./hum-worker.ts', import.meta.url), { type: 'module' })
  const answer = await runWorkerTask<{ notes: HumNote[] }>(
    worker,
    { samples, sampleRate, bpm },
    {
      signal,
      ...(progress ? { progress } : {}),
      transfer: [samples.buffer],
      failure: 'The melody analysis failed.',
    },
  )
  return answer.notes
}

/**
 * The notes of an attached WAV or FLAC file, read and heard in the same Worker; `progress`
 * hears the share done. Aborting `signal` stops both. With no Worker it runs here.
 */
export async function hearFile(
  file: Uint8Array,
  name: string,
  {
    signal,
    progress,
    bpm,
  }: { signal?: AbortSignal; progress?: (share: number) => void; bpm?: number } = {},
): Promise<HumNote[]> {
  if (typeof Worker === 'undefined') {
    const [{ hearHum, MAX_HUM_SAMPLES, MAX_HUM_SECONDS }, { readHumAudio, tooLong }] =
      await Promise.all([
        import('@gladoffice/music-core/hum-hear'),
        import('@gladoffice/audio-core/hum-audio'),
      ])
    const work = async () => {
      const { samples, sampleRate } = readHumAudio(file, name, {
        maxSeconds: MAX_HUM_SECONDS,
        maxSamples: MAX_HUM_SAMPLES,
      })
      if (samples.length > MAX_HUM_SECONDS * sampleRate) throw tooLong(name, MAX_HUM_SECONDS)
      return hearHum(samples, sampleRate, progress, bpm).notes
    }
    return untilAborted(work(), signal)
  }
  const worker = new Worker(new URL('./hum-worker.ts', import.meta.url), { type: 'module' })
  const answer = await runWorkerTask<{ notes: HumNote[] }>(
    worker,
    { file, name, bpm },
    {
      signal,
      ...(progress ? { progress } : {}),
      // copied, not transferred: the attachment's bytes may be a view others still hold
      failure: 'The melody analysis failed.',
    },
  )
  return answer.notes
}
