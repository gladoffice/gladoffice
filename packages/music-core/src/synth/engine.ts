// SPDX-License-Identifier: Apache-2.0
/**
 * The editor's renderer (docs/spec/music/synthesizer.md, Incremental rendering): a score in
 * time order, window by window. It holds the rendered segments (track × bar, by content) up to
 * a budget, and never a buffer as long as the piece. From the piece's start its chunks equal
 * the same slices of a whole render to the bit; from a later place it warms the reverb and the
 * compressor up first, and matches them to below −90 dB. An edit renders only the spans it
 * changes that way (`changes`), from the segments held and the new ones.
 */
import { arrange } from '../arrange'
import { playedScore } from '../played-track'
import type { MusicDoc } from '../model'
import { reverbPlan, type ReverbPlan } from './reverb'
import { CutReverb, tailCuts } from './cuts'
import { applyMaster, compressorFor } from './master'
import {
  SAMPLE_RATE,
  aloneMix,
  byStart,
  renderLength,
  renderSegment,
  segmentSpecs,
  trackGains,
  type SegmentSpec,
  type StereoBuffer,
  type TrackGains,
} from './render'

// what a measurement of the render needs beside it, without the package's index (zod)
export { arrange, secondsAt } from '../arrange'
export { playedScore } from '../played-track'

interface Placement {
  spec: SegmentSpec
  gains: TrackGains
}

export interface RenderStats {
  /** segments rendered by this update */
  rendered: number
  /** segments reused from the cache */
  reused: number
  ms: number
}

/** A slice of a progressive render's output, from the piece's sample `from`. */
export interface RenderChunk {
  from: number
  left: Float32Array
  right: Float32Array
}

/** A render in time order (`MusicRenderer.progressive`). */
export interface ProgressiveRender {
  /** samples the whole piece lasts */
  readonly length: number
  /** the first sample it outputs */
  readonly start: number
  /** where its output ends */
  readonly end: number
  /** its chunks equal the same slices of a full render (it starts at the piece's start) */
  readonly exact: boolean
  /** where the next chunk starts; `end` once done */
  readonly position: number
  /** segments rendered so far */
  readonly rendered: number
  /** segments taken from the cache so far */
  readonly reused: number
  /** Renders the next `samples` of output (at least one), or returns null once done. */
  next(samples: number): RenderChunk | null
}

/** One second of warm-up for the compressor's detector (its release takes 0.1 s per e-fold). */
const DETECTOR_WARMUP_SECONDS = 1
/** the chunks of a render nobody waits for piece by piece, in seconds */
const WHOLE_CHUNK_SECONDS = 8

/** A piece over this many seconds is long: its sound is kept in 16 bits, and its memory matters. */
const LONG_SECONDS = 600
/** bytes the sound of a piece and its rendered segments may take together */
const SOUND_BUDGET = 320e6
/** bytes of segments held however long the piece is: those around a few edits */
const LEAST_SEGMENTS = 64e6

const silent = (g: TrackGains) => !g.dryL && !g.dryR
const sameGains = (a: TrackGains, b: TrackGains) =>
  a.dryL === b.dryL && a.dryR === b.dryR && a.sendL === b.sendL && a.sendR === b.sendR

/** A score laid out for rendering: it holds no sound, and never changes with the document. */
export interface ScorePlan {
  /** the score as it plays (`playedScore`) */
  readonly doc: MusicDoc
  /** in time order, by track, start and side */
  readonly placements: ReadonlyMap<string, Placement>
  readonly reverb: ReverbPlan
  /** piece samples where the reverb's tail is cut (cuts.ts) */
  readonly cuts: number[]
  /** samples */
  readonly length: number
  /** over ten minutes (docs/spec/music/synthesizer.md, Incremental rendering) */
  readonly long: boolean
  /** samples until what is before is below −90 dB: the reverb's and the detector's */
  readonly settle: number
  /** the settings that act on the whole piece */
  readonly settings: string
}

export class MusicRenderer {
  /** rendered segments by content, the least recently used first */
  private segments = new Map<string, Float32Array>()
  private held = 0
  constructor(readonly sampleRate = SAMPLE_RATE) {}

  plan(source: MusicDoc): ScorePlan {
    const doc = playedScore(source)
    const sr = this.sampleRate
    const arrangement = arrange(doc)
    const specs = segmentSpecs(doc, arrangement, sr)
    const cuts = tailCuts(doc, arrangement, sr).reverb
    const { reverb, driveDb, gainDb, limiter, compression } = doc.master
    const network = reverbPlan(reverb, sr)
    const length = renderLength(specs, network.tail)
    // a tempo that is not a number puts notes nowhere: refuse it as a whole render's buffers would
    if (!Number.isSafeInteger(length) || length < 0)
      throw new RangeError(`Invalid typed array length: ${length}`)
    return {
      doc,
      placements: new Map(
        byStart(specs).map((spec) => [
          `${spec.track.id}:${spec.start}:${spec.pan?.side ?? ''}`,
          { spec, gains: trackGains(doc, spec) },
        ]),
      ),
      reverb: network,
      cuts,
      length,
      long: length > LONG_SECONDS * sr,
      settle: Math.ceil(network.tail * 1.5) + Math.round(DETECTOR_WARMUP_SECONDS * sr),
      settings: JSON.stringify([length, cuts, reverb, driveDb, gainDb, limiter, compression]),
    }
  }

  /** The whole score at once. */
  update(doc: MusicDoc): StereoBuffer & { stats: RenderStats } {
    const began = performance.now()
    const pass = this.progressive(doc)
    const left = new Float32Array(pass.length)
    const right = new Float32Array(pass.length)
    for (let chunk; (chunk = pass.next(WHOLE_CHUNK_SECONDS * this.sampleRate));) {
      left.set(chunk.left, chunk.from)
      right.set(chunk.right, chunk.from)
    }
    const { rendered, reused } = pass
    return {
      left,
      right,
      sampleRate: this.sampleRate,
      stats: { rendered, reused, ms: performance.now() - began },
    }
  }

  /**
   * Where the sound of `after` differs from that of `before`, as [from, to) samples in time order,
   * each with the time until the reverb and the compressor are the same again. Null when a
   * setting or the length of the whole piece differs.
   */
  changes(before: ScorePlan, after: ScorePlan): [number, number][] | null {
    if (before.settings !== after.settings) return null
    const spans: [number, number][] = []
    const compare = (a: ScorePlan, b: ScorePlan) => {
      for (const [id, { spec, gains }] of a.placements) {
        if (silent(gains)) continue
        const other = b.placements.get(id)
        if (!other || other.spec.key !== spec.key || !sameGains(other.gains, gains))
          spans.push([spec.start, Math.min(after.length, spec.start + spec.length + after.settle)])
      }
    }
    compare(before, after)
    compare(after, before)
    spans.sort((a, b) => a[0] - b[0])
    const merged: [number, number][] = []
    for (const span of spans) {
      const last = merged.at(-1)
      // one render through the gap costs no more than the warm-up of a second one
      if (last && span[0] - after.settle <= last[1]) last[1] = Math.max(last[1], span[1])
      else merged.push(span)
    }
    return merged
  }

  /**
   * Render a score in time order, chunk by chunk, over the piece's samples [from, to) (default
   * all of it). From a later place the reverb and the compressor start at rest `settle` samples
   * earlier. `hear` gets, chunk by chunk, each track alone as one channel with the power of both
   * sides (zeros when it is not heard) and then (null) the mix of the tracks, before the reverb
   * and the master; the channels are its own only during the call.
   */
  progressive(
    score: MusicDoc | ScorePlan,
    from = 0,
    to = Infinity,
    hear?: (track: string | null, channels: Float32Array[]) => void,
  ): ProgressiveRender {
    const plan = 'placements' in score ? score : this.plan(score)
    const { doc, length, long, settle } = plan
    const sr = this.sampleRate
    const end = Math.max(0, Math.min(Math.round(to), length))
    let start = Math.max(0, Math.min(Math.round(from), end))
    // close to the start, the exact render gets there as soon
    if (start <= settle) start = 0
    const base = Math.max(0, start - settle)
    const placements = [...plan.placements.values()]
    const keys = new Set(placements.map(({ spec }) => spec.key))
    for (const key of this.segments.keys()) if (!keys.has(key)) this.drop(key)
    const limit = Math.max(LEAST_SEGMENTS, SOUND_BUDGET - length * (long ? 4 : 8)) / 4
    const reverb = new CutReverb(plan.reverb, plan.cuts, base, sr)
    const compressor = compressorFor(doc.master, sr)
    const { wet } = doc.master.reverb
    let index = 0
    /** the segments that sound in the window, in time order */
    let active: (Placement & { samples: Float32Array })[] = []
    let position = base
    let rendered = 0
    let reused = 0

    /** The mix of the tracks over [a, b) into silent buffers, and what goes to the reverb. */
    const mix = (
      a: number,
      b: number,
      left: Float32Array,
      right: Float32Array,
      sendL: Float64Array,
      sendR: Float64Array,
    ) => {
      for (; index < placements.length && placements[index]!.spec.start < b; index++) {
        const placement = placements[index]!
        const { spec, gains } = placement
        // what a mute or a solo silences is held for its return, but not at a long piece's cost
        if (spec.start + spec.length <= a || (long && silent(gains))) continue
        let samples = this.segments.get(spec.key)
        if (samples) {
          this.segments.delete(spec.key)
          reused++
        } else {
          samples = renderSegment(spec, doc.seed, sr)
          this.held += samples.length
          rendered++
        }
        this.segments.set(spec.key, samples)
        for (const key of this.segments.keys()) {
          if (this.held <= limit || key === spec.key) break
          this.drop(key)
        }
        active.push({ ...placement, samples })
      }
      for (const { spec, gains, samples } of active) {
        const n = Math.min(samples.length, b - spec.start)
        const sends = gains.sendL !== 0 || gains.sendR !== 0
        for (let i = Math.max(0, a - spec.start); i < n; i++) {
          const x = samples[i]!
          const at = spec.start + i - a
          left[at] = left[at]! + x * gains.dryL
          right[at] = right[at]! + x * gains.dryR
          if (sends) {
            sendL[at] = sendL[at]! + x * gains.sendL
            sendR[at] = sendR[at]! + x * gains.sendR
          }
        }
      }
    }
    const tell = (a: number, left: Float32Array, right: Float32Array) => {
      for (const { id } of doc.tracks) {
        const alone = new Float32Array(left.length)
        const add = aloneMix(alone)
        for (const { spec, gains, samples } of active)
          if (spec.track.id === id) add(samples, spec.start - a, gains, spec.pan?.side)
        hear!(id, [alone])
      }
      hear!(null, [left, right])
    }

    return {
      length,
      start,
      end,
      exact: start === 0,
      get position() {
        return Math.max(position, start)
      },
      get rendered() {
        return rendered
      },
      get reused() {
        return reused
      },
      next: (samples: number): RenderChunk | null => {
        if (position >= end) return null
        const a = position
        const from = Math.max(a, start)
        const b = Math.min(end, from + Math.max(1, Math.round(samples)))
        const n = b - a
        const left = new Float32Array(n)
        const right = new Float32Array(n)
        const sendL = new Float64Array(n)
        const sendR = new Float64Array(n)
        mix(a, b, left, right, sendL, sendR)
        if (hear) tell(a, left, right)
        active = active.filter(({ spec }) => spec.start + spec.length > b)
        const wetL = new Float32Array(n)
        const wetR = new Float32Array(n)
        reverb.process(sendL, sendR, 0, n, wetL, wetR, 0, 1)
        for (let i = 0; i < n; i++) {
          left[i] = left[i]! + wet * wetL[i]!
          right[i] = right[i]! + wet * wetR[i]!
        }
        applyMaster(doc.master, left, right, sr, compressor)
        position = b
        return from === a
          ? { from, left, right }
          : { from, left: left.slice(from - a), right: right.slice(from - a) }
      },
    }
  }

  private drop(key: string): void {
    this.held -= this.segments.get(key)!.length
    this.segments.delete(key)
  }
}
