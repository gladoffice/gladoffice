// SPDX-License-Identifier: Apache-2.0
/**
 * The reverb (docs/spec/music.md, Synthesizer): a feedback delay network of eight lines
 * with a Householder mix, input diffusion, a lowpass per line for damping and a
 * pre-delay. Each line's feedback gives −60 dB after `decay` seconds; the impulse
 * response is scaled to unit energy, as the reference's noise impulse was. O(n) and
 * deterministic: a render from the start reproduces any slice exactly.
 */
import type { Reverb } from '../model'

/** Line lengths at 44.1 kHz: mutually prime, 23-61 ms, for a dense, even tail. */
const LINES = [1009, 1201, 1427, 1607, 1867, 2063, 2357, 2687]
/** Input diffusers (all-pass) per channel. */
const DIFFUSERS = [
  [142, 379],
  [173, 331],
]
const DIFFUSION = 0.6

export interface ReverbState {
  lines: Float64Array[]
  positions: Int32Array
  filters: Float64Array
  diffusers: Float64Array[]
  diffusePositions: Int32Array
  pre: Float64Array[]
  prePosition: number
}

export interface ReverbPlan {
  lengths: number[]
  gains: Float64Array
  damping: number
  preDelay: number
  diffuserLengths: number[][]
  /** scale to a unit-energy impulse response */
  scale: number
  /** samples of tail after the input ends */
  tail: number
}

function freshState(plan: ReverbPlan): ReverbState {
  return {
    lines: plan.lengths.map((n) => new Float64Array(n)),
    positions: new Int32Array(plan.lengths.length),
    filters: new Float64Array(plan.lengths.length),
    diffusers: plan.diffuserLengths.flat().map((n) => new Float64Array(n)),
    diffusePositions: new Int32Array(plan.diffuserLengths.flat().length),
    pre: [new Float64Array(plan.preDelay + 1), new Float64Array(plan.preDelay + 1)],
    prePosition: 0,
  }
}

/**
 * Run the network over `count` samples of the send bus from `from`, adding
 * `gain × scale ×` its output into the out arrays at the same index minus `outFrom`.
 */
function run(
  plan: ReverbPlan,
  state: ReverbState,
  sendL: ArrayLike<number>,
  sendR: ArrayLike<number>,
  from: number,
  count: number,
  outL: Float32Array | Float64Array | null,
  outR: Float32Array | Float64Array | null,
  outFrom: number,
  gain: number,
): void {
  const { lines, positions, filters, diffusers, diffusePositions, pre } = state
  const { lengths, gains, damping } = plan
  const lineCount = lengths.length
  const mix = 2 / lineCount
  const out = new Float64Array(lineCount)
  const k = gain * plan.scale
  const preL = pre[0]!
  const preR = pre[1]!
  const preLength = preL.length
  let prePosition = state.prePosition
  for (let n = 0; n < count; n++) {
    const index = from + n
    // pre-delay
    let inL = preL[prePosition]!
    let inR = preR[prePosition]!
    preL[prePosition] = index < sendL.length ? sendL[index]! : 0
    preR[prePosition] = index < sendR.length ? sendR[index]! : 0
    prePosition = prePosition + 1 === preLength ? 0 : prePosition + 1
    // input diffusion: two all-passes per channel
    for (let d = 0; d < 2; d++) {
      for (let c = 0; c < 2; c++) {
        const which = c * 2 + d
        const line = diffusers[which]!
        const p = diffusePositions[which]!
        const delayed = line[p]!
        const x = c === 0 ? inL : inR
        const v = x + DIFFUSION * delayed
        line[p] = v
        diffusePositions[which] = p + 1 === line.length ? 0 : p + 1
        const y = delayed - DIFFUSION * v
        if (c === 0) inL = y
        else inR = y
      }
    }
    // read every line, damp it, mix (Householder), feed back with the input
    let sum = 0
    for (let i = 0; i < lineCount; i++) {
      const v = lines[i]![positions[i]!]!
      const f = filters[i]! + (1 - damping) * (v - filters[i]!)
      filters[i] = f
      out[i] = f * gains[i]!
      sum += out[i]!
    }
    sum *= mix
    let wetL = 0
    let wetR = 0
    for (let i = 0; i < lineCount; i++) {
      const v = out[i]!
      const line = lines[i]!
      const p = positions[i]!
      line[p] = v - sum + (i & 1 ? inR : inL)
      positions[i] = p + 1 === line.length ? 0 : p + 1
      if (i & 1) wetR += i & 2 ? -v : v
      else wetL += i & 2 ? -v : v
    }
    const o = index - outFrom
    if (outL && outR && o >= 0 && o < outL.length) {
      outL[o] = outL[o]! + k * wetL
      outR[o] = outR[o]! + k * wetR
    }
  }
  state.prePosition = prePosition
}

const plans = new Map<string, ReverbPlan>()

/** The network for a reverb setting at a sample rate, with its unit-energy scale. */
export function reverbPlan(reverb: Reverb, sr: number): ReverbPlan {
  const key = JSON.stringify([reverb.decay, reverb.preDelayMs, reverb.damping, sr])
  const cached = plans.get(key)
  if (cached) return cached
  const ratio = sr / 44_100
  const lengths = LINES.map((n) => Math.max(1, Math.round(n * ratio)))
  const gains = new Float64Array(lengths.map((n) => 10 ** ((-3 * n) / (reverb.decay * sr))))
  const preDelay = Math.round((reverb.preDelayMs / 1000) * sr)
  const plan: ReverbPlan = {
    lengths,
    gains,
    damping: Math.min(0.95, reverb.damping * 0.9),
    preDelay,
    diffuserLengths: DIFFUSERS.map((pair) => pair.map((n) => Math.max(1, Math.round(n * ratio)))),
    scale: 1,
    tail: preDelay + Math.round(reverb.decay * sr),
  }
  // measure the impulse response's energy (the left input's, both outputs)
  const length = plan.tail
  const impulse = new Float64Array(length)
  impulse[0] = 1
  const left = new Float64Array(length)
  const right = new Float64Array(length)
  run(plan, freshState(plan), impulse, new Float64Array(length), 0, length, left, right, 0, 1)
  let energy = 0
  for (let i = 0; i < length; i++) energy += left[i]! * left[i]! + right[i]! * right[i]!
  plan.scale = energy > 0 ? 1 / Math.sqrt(energy / 2) : 0
  if (plans.size > 8) plans.clear()
  plans.set(key, plan)
  return plan
}

/**
 * Reverberate the send bus (starting at sample 0) and add `gain ×` the result into the
 * out arrays, whose first sample is the piece's sample `outFrom`. The network runs from
 * the start of the send, so any slice is exact.
 */
export function reverberate(
  plan: ReverbPlan,
  sendL: ArrayLike<number>,
  sendR: ArrayLike<number>,
  outL: Float32Array | Float64Array,
  outR: Float32Array | Float64Array,
  outFrom: number,
  gain: number,
): void {
  const count = outFrom + outL.length
  run(plan, freshState(plan), sendL, sendR, 0, count, outL, outR, outFrom, gain)
}

/**
 * The reverb of a send that is silent outside `count` samples starting at the piece's
 * sample `at`, added `gain ×` into the out arrays from `at`, for `count` samples plus
 * 1.5 × the decay (by then the response is below −90 dB).
 */
export function reverberateRange(
  plan: ReverbPlan,
  sendL: ArrayLike<number>,
  sendR: ArrayLike<number>,
  count: number,
  outL: Float32Array | Float64Array,
  outR: Float32Array | Float64Array,
  at: number,
  gain: number,
): number {
  const length = Math.min(outL.length - at, count + Math.ceil(plan.tail * 1.5))
  if (length > 0) run(plan, freshState(plan), sendL, sendR, 0, length, outL, outR, -at, gain)
  return Math.max(0, length)
}
