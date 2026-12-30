// SPDX-License-Identifier: Apache-2.0
/**
 * Incremental rendering (docs/spec/music.md, Incremental rendering) for the editor's
 * Worker. Segments are cached per track × bar by content. An update renders only new
 * segments, adds their difference to the dry bus, and adds the reverb of the difference
 * of the send bus to the cached reverb (the reverb is linear; the difference's response
 * is cut 1.5 × the decay after it ends, below −90 dB). Only the changed span goes through
 * the master again; with the compressor on, from its detector state before the span and on
 * past it until the detector agrees with the stored state again. A new length or reverb
 * setting rebuilds everything from the cache; a new master setting reruns the master.
 *
 * A progressive render (docs/spec/music.md, Transport › Progressive rendering) does the
 * same rebuild in time order, chunk by chunk, so playback can start after the first
 * chunk: from the piece's start its chunks equal the same slices of `update`'s output to
 * the bit; from a later place it warms the reverb and the compressor up first.
 */
import { arrange } from '../arrange'
import { playedScore } from '../played-track'
import type { Master, MusicDoc } from '../model'
import { reverbPlan, type ReverbPlan } from './reverb'
import { CutReverb, tailCuts } from './cuts'
import { applyMaster, compressed, compressorFor, outputStage } from './master'
import {
  SAMPLE_RATE,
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
  track: string
  key: string
  start: number
  gains: TrackGains
}

export interface RenderStats {
  /** segments rendered by this update */
  rendered: number
  /** segments reused from the cache */
  reused: number
  /** everything was rebuilt from the cache */
  full: boolean
  /** the span of samples whose output changed, or null */
  changed: [number, number] | null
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
  /** samples the whole render lasts */
  readonly length: number
  /** the first sample it outputs */
  readonly start: number
  /** its chunks equal the same slices of a full render (it starts at the piece's start) */
  readonly exact: boolean
  /** where the next chunk starts; `length` once done */
  readonly position: number
  /** segments rendered so far (the rest came from the cache) */
  readonly rendered: number
  /** Renders the next `samples` of output (at least one), or returns null once done. */
  next(samples: number): RenderChunk | null
}

/** One second of warm-up for the compressor's detector (its release takes 0.1 s per e-fold). */
const DETECTOR_WARMUP_SECONDS = 1

const sameGains = (a: TrackGains, b: TrackGains) =>
  a.dryL === b.dryL && a.dryR === b.dryR && a.sendL === b.sendL && a.sendR === b.sendR

interface Prepared {
  /** the score given; `doc` is it as it plays (`playedScore`) */
  source: MusicDoc
  doc: MusicDoc
  specs: SegmentSpec[]
  plan: ReverbPlan
  /** piece samples where the reverb's tail is cut (cuts.ts) */
  cuts: number[]
  length: number
  next: Map<string, Placement>
  reverbKey: string
  outputKey: string
}

export class MusicRenderer {
  private segments = new Map<string, Float32Array>()
  private placements = new Map<string, Placement>()
  private dryL = new Float32Array(0)
  private dryR = new Float32Array(0)
  /** the reverb of the send bus at unit gain */
  private wetL = new Float32Array(0)
  private wetR = new Float32Array(0)
  private outL = new Float32Array(0)
  private outR = new Float32Array(0)
  /** the compressor's detector state after each sample of the output */
  private levels = new Float32Array(0)
  private reverbKey = ''
  private outputKey = ''
  /** bumped whenever the mix state is replaced, so a stale progressive render stops */
  private generation = 0
  private prepared: Prepared | null = null
  constructor(readonly sampleRate = SAMPLE_RATE) {}

  /**
   * The segments and keys of `doc`. `quickUpdate` keeps them for the `update` or
   * `progressive` call on the same document right after it; any other call computes
   * them afresh (a caller may change a document in place between renders).
   */
  private prepare(source: MusicDoc, keep = false): Prepared {
    const kept = this.prepared
    this.prepared = null
    if (kept?.source === source) return keep ? (this.prepared = kept) : kept
    const doc = playedScore(source)
    const sr = this.sampleRate
    const arrangement = arrange(doc)
    const specs = segmentSpecs(doc, arrangement, sr)
    const cuts = tailCuts(doc, arrangement, sr).reverb
    const plan = reverbPlan(doc.master.reverb, sr)
    const length = renderLength(specs, plan.tail)
    // a tempo that is not a number puts notes nowhere: refuse it as a full render's buffers would
    if (!Number.isSafeInteger(length) || length < 0)
      throw new RangeError(`Invalid typed array length: ${length}`)
    const next = new Map<string, Placement>()
    for (const spec of byStart(specs))
      next.set(`${spec.track.id}:${spec.start}`, {
        track: spec.track.id,
        key: spec.key,
        start: spec.start,
        gains: trackGains(doc, spec.track, spec.section),
      })
    const prepared: Prepared = {
      source,
      doc,
      specs,
      plan,
      cuts,
      length,
      next,
      reverbKey: JSON.stringify([
        length,
        cuts,
        doc.master.reverb.decay,
        doc.master.reverb.preDelayMs,
        doc.master.reverb.damping,
      ]),
      outputKey: JSON.stringify([
        doc.master.reverb.wet,
        doc.master.driveDb,
        doc.master.gainDb,
        doc.master.limiter,
        doc.master.compression,
      ]),
    }
    if (keep) this.prepared = prepared
    return prepared
  }

  /**
   * Whether `update(doc)` has little to do: at most `budget` samples of new segments to
   * render (a few bars, not a whole track), and a patch of the last render or a short
   * piece to rebuild.
   */
  quickUpdate(doc: MusicDoc, budget: number): boolean {
    const p = this.prepare(doc, true)
    if (p.reverbKey !== this.reverbKey && !(p.length <= budget)) return false
    let missing = 0
    for (const spec of p.specs)
      if (!this.segments.has(spec.key) && (missing += spec.length) > budget) return false
    return true
  }

  update(doc: MusicDoc): StereoBuffer & { stats: RenderStats } {
    const began = performance.now()
    this.generation++
    const sr = this.sampleRate
    const p = this.prepare(doc)
    const { specs, plan, cuts, length, next } = p
    let rendered = 0
    let reused = 0
    const used = new Set<string>()
    for (const spec of specs) {
      if (!this.segments.has(spec.key)) {
        this.segments.set(spec.key, renderSegment(spec, p.doc.seed, sr))
        rendered++
      } else reused++
      used.add(spec.key)
    }
    let changed: [number, number] | null
    const full = p.reverbKey !== this.reverbKey
    if (full) {
      this.rebuild(next, length, plan, cuts)
      changed = [0, length]
    } else changed = this.patch(next, plan, cuts)
    this.placements = next
    this.reverbKey = p.reverbKey
    for (const key of this.segments.keys()) if (!used.has(key)) this.segments.delete(key)
    if (full || p.outputKey !== this.outputKey) {
      this.outL = new Float32Array(length)
      this.outR = new Float32Array(length)
      this.levels = new Float32Array(length)
      this.output(p.doc.master, 0, length)
      changed = [0, length]
    } else if (changed) changed = [changed[0], this.output(p.doc.master, changed[0], changed[1])]
    this.outputKey = p.outputKey
    return {
      left: this.outL.slice(),
      right: this.outR.slice(),
      sampleRate: sr,
      stats: { rendered, reused, full, changed, ms: performance.now() - began },
    }
  }

  /** The last `update`'s mix of the tracks, before the reverb and the master. */
  get dryMix(): [Float32Array, Float32Array] {
    return [this.dryL, this.dryR]
  }

  /**
   * One track's part of `dryMix` from the segments held, as one channel with the power of
   * both sides (a pan keeps it). Zeros for a track that is not heard.
   */
  dryTrack(id: string): Float32Array {
    const out = new Float32Array(this.dryL.length)
    for (const p of this.placements.values()) {
      const gain = p.track === id ? Math.hypot(p.gains.dryL, p.gains.dryR) : 0
      if (!gain) continue
      const samples = this.segments.get(p.key)!
      for (let i = 0; i < samples.length; i++) out[p.start + i]! += samples[i]! * gain
    }
    return out
  }

  /**
   * Render `doc` in time order, chunk by chunk, from the piece's sample `from` (default
   * the start). From the start the chunks equal `update(doc)`'s output to the bit, and
   * once the last chunk is out the renderer holds the same state as after `update(doc)`,
   * so later edits patch it. From a later place the reverb and the compressor start at
   * rest 1.5 × the reverb's tail plus a second earlier, and the output matches a full
   * render to below −90 dB; the renderer's mix state is left alone (only the segment
   * cache grows). Any `update` or newer `progressive` call stops an older render.
   */
  progressive(doc: MusicDoc, from = 0): ProgressiveRender {
    const p = this.prepare(doc)
    const { length, plan, cuts } = p
    const sr = this.sampleRate
    const warmup = Math.ceil(plan.tail * 1.5) + Math.round(DETECTOR_WARMUP_SECONDS * sr)
    let start = Math.max(0, Math.min(Math.round(from), length))
    // close to the start, the exact render gets there as soon
    if (start <= warmup) start = 0
    const exact = start === 0
    // the first sample mixed: the warm-up before `start`
    const base = exact ? 0 : Math.max(0, start - warmup)
    const span = length - base
    const generation = ++this.generation
    let dryL: Float32Array, dryR: Float32Array, wetL: Float32Array, wetR: Float32Array
    let outL: Float32Array, outR: Float32Array, levels: Float32Array | null
    if (exact) {
      // the renderer's own state, rebuilt in place; invalid until the last chunk
      this.reverbKey = ''
      this.outputKey = ''
      dryL = this.dryL = new Float32Array(length)
      dryR = this.dryR = new Float32Array(length)
      wetL = this.wetL = new Float32Array(length)
      wetR = this.wetR = new Float32Array(length)
      outL = this.outL = new Float32Array(length)
      outR = this.outR = new Float32Array(length)
      levels = this.levels = new Float32Array(length)
    } else {
      dryL = new Float32Array(span)
      dryR = new Float32Array(span)
      wetL = new Float32Array(span)
      wetR = new Float32Array(span)
      outL = new Float32Array(span)
      outR = new Float32Array(span)
      levels = null
    }
    const sendL = new Float64Array(span)
    const sendR = new Float64Array(span)
    const reverb = new CutReverb(plan, cuts, base, sr)
    const master = p.doc.master
    const compressor = compressorFor(master, sr)
    const out = outputStage(master)
    const wet = master.reverb.wet
    // every placement reaching the mixed span, in the order `rebuild` adds them
    const placements = [...p.next.values()]
    const keyOf = new Map(p.specs.map((s) => [s.key, s]))
    let index = 0
    let position = base
    let rendered = 0

    const mix = (to: number) => {
      for (; index < placements.length && placements[index]!.start < to; index++) {
        const placement = placements[index]!
        const spec = keyOf.get(placement.key)!
        if (placement.start + spec.length <= base) continue
        let samples = this.segments.get(placement.key)
        if (!samples) {
          samples = renderSegment(spec, p.doc.seed, sr)
          this.segments.set(placement.key, samples)
          rendered++
        }
        this.addTo(samples, placement, 1, dryL, dryR, sendL, sendR, base)
      }
    }
    /** master(dry + wet × reverb level) over [a, b) of the mixed span */
    const master_ = (a: number, b: number) => {
      if (!compressor) {
        const left = outL.subarray(a, b)
        const right = outR.subarray(a, b)
        for (let i = a; i < b; i++) {
          left[i - a] = dryL[i]! + wet * wetL[i]!
          right[i - a] = dryR[i]! + wet * wetR[i]!
        }
        applyMaster(master, left, right, sr)
        return
      }
      for (let i = a; i < b; i++) {
        const l = dryL[i]! + wet * wetL[i]!
        const r = dryR[i]! + wet * wetR[i]!
        const g = compressor.step(Math.fround(l), Math.fround(r))
        if (levels) levels[i] = compressor.level
        outL[i] = out(compressed(Math.fround(l), g))
        outR[i] = out(compressed(Math.fround(r), g))
      }
    }

    let finished = false
    /** from the start, the renderer now holds what `update(doc)` would have left */
    const finish = () => {
      finished = true
      if (!exact) return
      this.placements = p.next
      this.reverbKey = p.reverbKey
      this.outputKey = p.outputKey
      const used = new Set(p.specs.map((s) => s.key))
      for (const key of this.segments.keys()) if (!used.has(key)) this.segments.delete(key)
    }

    return {
      length,
      start,
      exact,
      get position() {
        return Math.max(position, start)
      },
      get rendered() {
        return rendered
      },
      next: (samples: number): RenderChunk | null => {
        if (generation !== this.generation)
          throw new Error('a newer render replaced this progressive render')
        if (position >= length) {
          if (!finished) finish()
          return null
        }
        const from = Math.max(position, start)
        const to = Math.min(length, from + Math.max(1, Math.round(samples)))
        mix(to)
        reverb.process(sendL, sendR, position - base, to - position, wetL, wetR, 0, 1)
        master_(position - base, to - base)
        position = to
        if (position === length) finish()
        return {
          from,
          left: outL.slice(from - base, to - base),
          right: outR.slice(from - base, to - base),
        }
      },
    }
  }

  /**
   * out = master(dry + wet × reverb level) over [from, to), and with the compressor on
   * beyond `to` until its detector reaches the state stored there (the rest is then
   * unchanged). Returns the end of the samples written.
   */
  private output(master: Master, from: number, to: number): number {
    const wet = master.reverb.wet
    const compressor = compressorFor(master, this.sampleRate)
    if (!compressor) {
      const left = this.outL.subarray(from, to)
      const right = this.outR.subarray(from, to)
      for (let i = from; i < to; i++) {
        left[i - from] = this.dryL[i]! + wet * this.wetL[i]!
        right[i - from] = this.dryR[i]! + wet * this.wetR[i]!
      }
      applyMaster(master, left, right, this.sampleRate)
      return to
    }
    const out = outputStage(master)
    const { levels, outL, outR } = this
    compressor.level = from > 0 ? levels[from - 1]! : 0
    for (let i = from; i < levels.length; i++) {
      const l = this.dryL[i]! + wet * this.wetL[i]!
      const r = this.dryR[i]! + wet * this.wetR[i]!
      // Float32 like the stored mix, so the result equals a full render's
      const g = compressor.step(Math.fround(l), Math.fround(r))
      if (i >= to && compressor.level === levels[i]) return i
      levels[i] = compressor.level
      outL[i] = out(compressed(Math.fround(l), g))
      outR[i] = out(compressed(Math.fround(r), g))
    }
    return levels.length
  }

  /**
   * Add a segment's samples, signed, to dry buses and send buses whose first sample is
   * the piece's sample `base`.
   */
  private addTo(
    samples: Float32Array,
    p: Placement,
    sign: 1 | -1,
    dryL: Float32Array,
    dryR: Float32Array,
    sendL: Float64Array,
    sendR: Float64Array,
    base: number,
  ) {
    const { gains } = p
    const first = Math.max(0, base - p.start)
    const n = Math.min(samples.length, dryL.length + base - p.start)
    const sends = gains.sendL !== 0 || gains.sendR !== 0
    for (let i = first; i < n; i++) {
      const x = samples[i]! * sign
      const at = p.start + i - base
      dryL[at] = dryL[at]! + x * gains.dryL
      dryR[at] = dryR[at]! + x * gains.dryR
      if (sends) {
        sendL[at] = sendL[at]! + x * gains.sendL
        sendR[at] = sendR[at]! + x * gains.sendR
      }
    }
  }

  /** Add a placement's samples, signed, to the dry bus and to a send bus starting at `sendFrom`. */
  private add(
    p: Placement,
    sign: 1 | -1,
    sendL: Float64Array,
    sendR: Float64Array,
    sendFrom: number,
  ) {
    const samples = this.segments.get(p.key)
    if (!samples) return
    const { dryL, dryR } = this
    const { gains } = p
    const n = Math.min(samples.length, dryL.length - p.start)
    const sends = gains.sendL !== 0 || gains.sendR !== 0
    for (let i = 0; i < n; i++) {
      const x = samples[i]! * sign
      const at = p.start + i
      dryL[at] = dryL[at]! + x * gains.dryL
      dryR[at] = dryR[at]! + x * gains.dryR
      if (sends) {
        sendL[at - sendFrom] = sendL[at - sendFrom]! + x * gains.sendL
        sendR[at - sendFrom] = sendR[at - sendFrom]! + x * gains.sendR
      }
    }
  }

  private rebuild(next: Map<string, Placement>, length: number, plan: ReverbPlan, cuts: number[]) {
    this.dryL = new Float32Array(length)
    this.dryR = new Float32Array(length)
    this.wetL = new Float32Array(length)
    this.wetR = new Float32Array(length)
    const sendL = new Float64Array(length)
    const sendR = new Float64Array(length)
    // in time order (`prepare`), as a progressive render adds them
    for (const p of next.values()) this.add(p, 1, sendL, sendR, 0)
    new CutReverb(plan, cuts, 0, this.sampleRate).process(
      sendL,
      sendR,
      0,
      length,
      this.wetL,
      this.wetR,
      0,
      1,
    )
  }

  /** Apply the placements that changed; update() drops unused segments only after this. */
  private patch(
    next: Map<string, Placement>,
    plan: ReverbPlan,
    cuts: number[],
  ): [number, number] | null {
    const changes: [Placement, 1 | -1][] = []
    for (const [id, old] of this.placements) {
      const now = next.get(id)
      if (!now || now.key !== old.key || !sameGains(now.gains, old.gains)) changes.push([old, -1])
    }
    for (const [id, now] of next) {
      const old = this.placements.get(id)
      if (!old || now.key !== old.key || !sameGains(now.gains, old.gains)) changes.push([now, 1])
    }
    if (!changes.length) return null
    let lo = Infinity
    let hi = 0
    for (const [p] of changes) {
      lo = Math.min(lo, p.start)
      hi = Math.max(hi, p.start + (this.segments.get(p.key)?.length ?? 0))
    }
    hi = Math.min(hi, this.dryL.length)
    const sendL = new Float64Array(hi - lo)
    const sendR = new Float64Array(hi - lo)
    for (const [p, sign] of changes) this.add(p, sign, sendL, sendR, lo)
    // the reverb of the difference, which is silent outside [lo, hi), for 1.5 × the decay after it
    const reach = Math.max(0, Math.min(this.wetL.length - lo, hi - lo + Math.ceil(plan.tail * 1.5)))
    new CutReverb(plan, cuts, lo, this.sampleRate).process(
      sendL,
      sendR,
      0,
      reach,
      this.wetL,
      this.wetR,
      -lo,
      1,
    )
    return [lo, Math.min(this.dryL.length, Math.max(hi, lo + reach))]
  }
}
