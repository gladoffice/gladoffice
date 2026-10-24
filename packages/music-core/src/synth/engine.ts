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
 */
import { arrange } from '../arrange'
import type { Master, MusicDoc } from '../model'
import { reverbPlan, reverberate, reverberateRange, type ReverbPlan } from './reverb'
import { applyMaster, compressed, compressorFor, outputStage } from './master'
import {
  SAMPLE_RATE,
  renderLength,
  renderSegment,
  segmentSpecs,
  trackGains,
  type StereoBuffer,
  type TrackGains,
} from './render'

interface Placement {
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

const sameGains = (a: TrackGains, b: TrackGains) =>
  a.dryL === b.dryL && a.dryR === b.dryR && a.sendL === b.sendL && a.sendR === b.sendR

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
  constructor(readonly sampleRate = SAMPLE_RATE) {}

  update(doc: MusicDoc): StereoBuffer & { stats: RenderStats } {
    const began = performance.now()
    const sr = this.sampleRate
    const specs = segmentSpecs(doc, arrange(doc), sr)
    const plan = reverbPlan(doc.master.reverb, sr)
    const length = renderLength(specs, plan.tail)
    let rendered = 0
    let reused = 0
    const next = new Map<string, Placement>()
    const used = new Set<string>()
    for (const spec of specs) {
      if (!this.segments.has(spec.key)) {
        this.segments.set(spec.key, renderSegment(spec, doc.seed, sr))
        rendered++
      } else reused++
      used.add(spec.key)
      next.set(`${spec.track.id}:${spec.start}`, {
        key: spec.key,
        start: spec.start,
        gains: trackGains(doc, spec.track),
      })
    }
    const reverbKey = JSON.stringify([
      length,
      doc.master.reverb.decay,
      doc.master.reverb.preDelayMs,
      doc.master.reverb.damping,
    ])
    const outputKey = JSON.stringify([
      doc.master.reverb.wet,
      doc.master.driveDb,
      doc.master.gainDb,
      doc.master.limiter,
      doc.master.compression,
    ])
    let changed: [number, number] | null
    const full = reverbKey !== this.reverbKey
    if (full) {
      this.rebuild(next, length, plan)
      changed = [0, length]
    } else changed = this.patch(next, plan)
    this.placements = next
    this.reverbKey = reverbKey
    for (const key of this.segments.keys()) if (!used.has(key)) this.segments.delete(key)
    if (full || outputKey !== this.outputKey) {
      this.outL = new Float32Array(length)
      this.outR = new Float32Array(length)
      this.levels = new Float32Array(length)
      this.output(doc.master, 0, length)
      changed = [0, length]
    } else if (changed) changed = [changed[0], this.output(doc.master, changed[0], changed[1])]
    this.outputKey = outputKey
    return {
      left: this.outL.slice(),
      right: this.outR.slice(),
      sampleRate: sr,
      stats: { rendered, reused, full, changed, ms: performance.now() - began },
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

  private rebuild(next: Map<string, Placement>, length: number, plan: ReverbPlan) {
    this.dryL = new Float32Array(length)
    this.dryR = new Float32Array(length)
    this.wetL = new Float32Array(length)
    this.wetR = new Float32Array(length)
    const sendL = new Float64Array(length)
    const sendR = new Float64Array(length)
    for (const p of next.values()) this.add(p, 1, sendL, sendR, 0)
    reverberate(plan, sendL, sendR, this.wetL, this.wetR, 0, 1)
  }

  /** Apply the placements that changed; update() drops unused segments only after this. */
  private patch(next: Map<string, Placement>, plan: ReverbPlan): [number, number] | null {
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
    const reach = reverberateRange(plan, sendL, sendR, hi - lo, this.wetL, this.wetR, lo, 1)
    return [lo, Math.min(this.dryL.length, Math.max(hi, lo + reach))]
  }
}
