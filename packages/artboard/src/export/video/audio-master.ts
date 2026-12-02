// SPDX-License-Identifier: Apache-2.0
// A video export's mix normalised to a loudness (docs/spec/video.md, 4, Loudness): the
// mix measured a window at a time (ITU-R BS.1770-4, `@gladoffice/audio-core`'s meter), one
// gain to the target folded into every sound's volume, the limiter's ceiling lowered so
// the true peak stays at or under -1 dBTP, and measures again to make up what the
// limiter took. Runs on the page before the encoder; the encoder's mix only reads the
// volumes and the ceiling.
import { loudnessMeter } from '@gladoffice/audio-core'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import type { ArtboardDocument } from '../../types'
import { LOUDNESS_MAX, LOUDNESS_MIN } from '../../video/duck'
import { RATE, mixWindow, type AudioJob, type Source } from './audio-mix'

/**
 * the sample ceiling of a normalised mix: -1.5 dBFS, so the peaks between samples (true
 * peak) stay at or under -1 dBTP
 */
export const MASTER_CEILING = 10 ** (-1.5 / 20)

/** a video's loudness target (LUFS), or null when it is off (absent or out of range) */
export function loudnessTarget(doc: Pick<ArtboardDocument, 'kind' | 'film'>): number | null {
  const v = doc.kind === 'video' ? doc.film?.loudness : undefined
  return typeof v === 'number' && v >= LOUDNESS_MIN && v <= LOUDNESS_MAX ? v : null
}

/** seconds of sound measured between giving the page back */
const SECONDS_PER_SLICE = 4

/**
 * the integrated loudness of `job`'s mix (limited under `ceiling`, or not limited at all);
 * a long film's passes give the page back every few seconds of sound, so the export's
 * progress paints and its Cancel (`signal`) stops them
 */
async function measure(
  job: AudioJob,
  sources: ReadonlyMap<string, Source>,
  ceiling?: number,
  signal?: AbortSignal,
): Promise<number> {
  const meter = loudnessMeter(RATE, 2)
  for (let from = 0, second = 0; from < job.frames; from += RATE, second++) {
    if (second % SECONDS_PER_SLICE === 0) {
      await yieldToMain()
      if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError')
    }
    const n = Math.min(RATE, job.frames - from)
    meter.add(mixWindow(job.sounds, sources, from, n, job.frames, ceiling, ceiling !== undefined))
  }
  return meter.lufs()
}

const scaled = (job: AudioJob, db: number): AudioJob => {
  const k = 10 ** (db / 20)
  return { ...job, sounds: job.sounds.map((s) => ({ ...s, volume: s.volume * k })) }
}

/**
 * `job` normalised to `target` LUFS with its true peak at most -1 dBTP: its sounds' volumes
 * scaled by one gain and its ceiling at -1.5 dBFS. A silent mix is left as it is.
 */
export async function masterMix(
  job: AudioJob,
  target: number,
  signal?: AbortSignal,
): Promise<AudioJob> {
  const sources = new Map(job.sources)
  const raw = await measure(job, sources, undefined, signal)
  if (!Number.isFinite(raw)) return job
  let out: AudioJob = { ...scaled(job, target - raw), ceiling: MASTER_CEILING }
  // the limiter took some of it: corrections, measured as the encoder will mix it
  for (let pass = 0; pass < 3; pass++) {
    const limited = await measure(out, sources, MASTER_CEILING, signal)
    if (!Number.isFinite(limited) || Math.abs(target - limited) <= 0.2) break
    out = { ...scaled(out, target - limited), ceiling: MASTER_CEILING }
  }
  return out
}
