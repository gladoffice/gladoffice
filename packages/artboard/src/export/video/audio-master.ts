// SPDX-License-Identifier: Apache-2.0
// A video export's mix held under -1 dBTP and, when the film has one, normalised to a
// loudness (docs/spec/video.md, 4, Loudness): the mix measured a window at a time (ITU-R
// BS.1770-4, `@gladoffice/audio-core`'s meter), one gain to the target folded into every
// sound's volume, a lookahead gain envelope and the
// limiter's lowered ceiling so the true peak stays at or under -1 dBTP, and measures again
// to make up what the limiting took. Runs on the page before the encoder; the encoder's
// mix only reads the volumes, the envelope and the ceiling.
import { loudnessMeter } from '@gladoffice/audio-core'
import { limiterGains } from '@gladoffice/audio-core/dynamics'
import { truePeak } from '@gladoffice/audio-core/true-peak'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import type { ArtboardDocument } from '../../types'
import { LOUDNESS_MAX, LOUDNESS_MIN } from '../../video/duck'
import { ENVELOPE_BLOCK, RATE, mixWindow, type AudioJob, type Source } from './audio-mix'

/**
 * the sample ceiling of a normalised mix: -1.5 dBFS, so the peaks between samples (true
 * peak) stay at or under -1 dBTP
 */
export const MASTER_CEILING = 10 ** (-1.5 / 20)

/**
 * the envelope's ceiling (dBTP), under the soft limiter's: what the soft limiter still bends
 * is then small, and bending is what makes peaks between samples; the rest is room for the
 * AAC encoder, which overshoots on noisy hits
 */
const ENVELOPE_CEILING_DB = -2
const ENVELOPE_RELEASE_MS = 100

/** a video's loudness target (LUFS), or null when it is off (absent or out of range) */
export function loudnessTarget(doc: Pick<ArtboardDocument, 'kind' | 'film'>): number | null {
  const v = doc.kind === 'video' ? doc.film?.loudness : undefined
  return typeof v === 'number' && v >= LOUDNESS_MIN && v <= LOUDNESS_MAX ? v : null
}

/** frames of context a true-peak reading needs on each side: the filter's 12 taps */
const CONTEXT = 12

/** seconds of sound measured between giving the page back */
const SECONDS_PER_SLICE = 4

/**
 * the integrated loudness of `job`'s mix (limited under `ceiling`, or not limited at all);
 * `peaks`, when given, takes the true peak of each envelope block. A long film's
 * passes give the page back every few seconds of sound, so the export's progress paints and
 * its Cancel (`signal`) stops them
 */
async function measure(
  job: AudioJob,
  sources: ReadonlyMap<string, Source>,
  ceiling?: number,
  signal?: AbortSignal,
  peaks?: Float32Array,
): Promise<number> {
  const meter = loudnessMeter(RATE, 2)
  // the frames before each block, so the peaks between two blocks are measured (in the later)
  let before: Float32Array[] = [new Float32Array(0), new Float32Array(0)]
  for (let from = 0, second = 0; from < job.frames; from += RATE, second++) {
    if (second % SECONDS_PER_SLICE === 0) {
      await yieldToMain()
      if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError')
    }
    const n = Math.min(RATE, job.frames - from)
    const limit = ceiling !== undefined
    const window = mixWindow(job.sounds, sources, from, n, job.frames, ceiling, limit, job.envelope)
    // RATE is a whole number of blocks, so a window's blocks are whole
    if (peaks) {
      for (let i = 0; i < n; i += ENVELOPE_BLOCK) {
        const block = window.map((c, k) => {
          const own = c.subarray(Math.max(0, i - CONTEXT), i + ENVELOPE_BLOCK)
          if (i >= CONTEXT) return own
          const joined = new Float32Array(before[k]!.length + own.length)
          joined.set(before[k]!)
          joined.set(own, before[k]!.length)
          return joined
        })
        peaks[(from + i) / ENVELOPE_BLOCK] = truePeak(block)
      }
      before = window.map((c) => c.slice(Math.max(0, n - CONTEXT)))
    }
    meter.add(window)
  }
  return meter.lufs()
}

/** `job` with its sounds `db` louder, limited by the envelope of its `peaks` and the ceiling */
function leveled(job: AudioJob, peaks: Float32Array, db: number): AudioJob {
  const k = 10 ** (db / 20)
  const envelope = limiterGains([peaks.map((p) => p * k)], RATE / ENVELOPE_BLOCK, {
    gainDb: 0,
    ceilingDb: ENVELOPE_CEILING_DB,
    releaseMs: ENVELOPE_RELEASE_MS,
  })
  return {
    ...job,
    sounds: job.sounds.map((s) => ({ ...s, volume: s.volume * k })),
    ceiling: MASTER_CEILING,
    envelope,
  }
}

/**
 * `job` with its true peak at most -1 dBTP (the envelope, and with a target the ceiling at -1.5 dBFS) and,
 * with a `target`, normalised to that many LUFS by one gain on its sounds' volumes; every
 * export's mix goes through it (docs/spec/video.md, 4). A silent mix is left as it is.
 */
export async function masterMix(
  job: AudioJob,
  target: number | null,
  signal?: AbortSignal,
): Promise<AudioJob> {
  const sources = new Map(job.sources)
  // the sum is linear in the gain, so the raw peaks give the envelope for any gain
  const peaks = new Float32Array(Math.ceil(job.frames / ENVELOPE_BLOCK))
  const raw = await measure(job, sources, undefined, signal, peaks)
  if (!Number.isFinite(raw)) return job
  // without a loudness target only the envelope limits: the ceiling's soft knee would turn down
  // a mix that never overshoots
  if (target === null) return { ...leveled(job, peaks, 0), ceiling: job.ceiling }
  let db = target - raw
  let out = leveled(job, peaks, db)
  // the limiting took some of it: corrections, measured as the encoder will mix it
  for (let pass = 0; pass < 3; pass++) {
    const limited = await measure(out, sources, MASTER_CEILING, signal)
    if (!Number.isFinite(limited) || Math.abs(target - limited) <= 0.2) break
    db += target - limited
    out = leveled(job, peaks, db)
  }
  return out
}
