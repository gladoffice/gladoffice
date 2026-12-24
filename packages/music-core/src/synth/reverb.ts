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
/**
 * -600 dB: what the network holds under it becomes 0. In a long rest it would fade into
 * subnormal numbers, which processors compute 10 to 140 times slower, and never reach 0.
 * The lines need no test of their own: they hold sums of what is tested.
 */
const SILENT = 1e-30

interface ReverbState {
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
 * The eight lines are unrolled into locals: this loop is most of a render's reverb time.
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
  const keep = 1 - plan.damping
  const k = gain * plan.scale
  const preL = pre[0]!
  const preR = pre[1]!
  const preLength = preL.length
  let prePosition = state.prePosition
  const [dA, dB, dC, dD] = diffusers as [Float64Array, Float64Array, Float64Array, Float64Array]
  let qA = diffusePositions[0]!
  let qB = diffusePositions[1]!
  let qC = diffusePositions[2]!
  let qD = diffusePositions[3]!
  const nA = dA.length
  const nB = dB.length
  const nC = dC.length
  const nD = dD.length
  const sendLength = Math.min(sendL.length, sendR.length)
  const outLength = outL ? outL.length : 0
  const l0 = lines[0]!
  const n0 = l0.length
  const g0 = plan.gains[0]!
  let p0 = positions[0]!
  let f0 = filters[0]!
  const l1 = lines[1]!
  const n1 = l1.length
  const g1 = plan.gains[1]!
  let p1 = positions[1]!
  let f1 = filters[1]!
  const l2 = lines[2]!
  const n2 = l2.length
  const g2 = plan.gains[2]!
  let p2 = positions[2]!
  let f2 = filters[2]!
  const l3 = lines[3]!
  const n3 = l3.length
  const g3 = plan.gains[3]!
  let p3 = positions[3]!
  let f3 = filters[3]!
  const l4 = lines[4]!
  const n4 = l4.length
  const g4 = plan.gains[4]!
  let p4 = positions[4]!
  let f4 = filters[4]!
  const l5 = lines[5]!
  const n5 = l5.length
  const g5 = plan.gains[5]!
  let p5 = positions[5]!
  let f5 = filters[5]!
  const l6 = lines[6]!
  const n6 = l6.length
  const g6 = plan.gains[6]!
  let p6 = positions[6]!
  let f6 = filters[6]!
  const l7 = lines[7]!
  const n7 = l7.length
  const g7 = plan.gains[7]!
  let p7 = positions[7]!
  let f7 = filters[7]!
  for (let n = 0; n < count; n++) {
    const index = from + n
    // pre-delay
    let inL = preL[prePosition]!
    let inR = preR[prePosition]!
    const x = index < sendLength
    preL[prePosition] = x ? sendL[index]! : 0
    preR[prePosition] = x ? sendR[index]! : 0
    if (++prePosition === preLength) prePosition = 0
    // input diffusion: two all-passes per channel
    let delayed = dA[qA]!
    let v = inL + DIFFUSION * delayed
    if (Math.abs(v) < SILENT) v = 0
    dA[qA] = v
    if (++qA === nA) qA = 0
    inL = delayed - DIFFUSION * v
    delayed = dB[qB]!
    v = inL + DIFFUSION * delayed
    if (Math.abs(v) < SILENT) v = 0
    dB[qB] = v
    if (++qB === nB) qB = 0
    inL = delayed - DIFFUSION * v
    delayed = dC[qC]!
    v = inR + DIFFUSION * delayed
    if (Math.abs(v) < SILENT) v = 0
    dC[qC] = v
    if (++qC === nC) qC = 0
    inR = delayed - DIFFUSION * v
    delayed = dD[qD]!
    v = inR + DIFFUSION * delayed
    if (Math.abs(v) < SILENT) v = 0
    dD[qD] = v
    if (++qD === nD) qD = 0
    inR = delayed - DIFFUSION * v
    // read every line, damp it, mix (Householder), feed back with the input
    f0 += keep * (l0[p0]! - f0)
    if (Math.abs(f0) < SILENT) f0 = 0
    const o0 = f0 * g0
    f1 += keep * (l1[p1]! - f1)
    if (Math.abs(f1) < SILENT) f1 = 0
    const o1 = f1 * g1
    f2 += keep * (l2[p2]! - f2)
    if (Math.abs(f2) < SILENT) f2 = 0
    const o2 = f2 * g2
    f3 += keep * (l3[p3]! - f3)
    if (Math.abs(f3) < SILENT) f3 = 0
    const o3 = f3 * g3
    f4 += keep * (l4[p4]! - f4)
    if (Math.abs(f4) < SILENT) f4 = 0
    const o4 = f4 * g4
    f5 += keep * (l5[p5]! - f5)
    if (Math.abs(f5) < SILENT) f5 = 0
    const o5 = f5 * g5
    f6 += keep * (l6[p6]! - f6)
    if (Math.abs(f6) < SILENT) f6 = 0
    const o6 = f6 * g6
    f7 += keep * (l7[p7]! - f7)
    if (Math.abs(f7) < SILENT) f7 = 0
    const o7 = f7 * g7
    const sum = (o0 + o1 + o2 + o3 + o4 + o5 + o6 + o7) * 0.25
    l0[p0] = o0 - sum + inL
    if (++p0 === n0) p0 = 0
    l1[p1] = o1 - sum + inR
    if (++p1 === n1) p1 = 0
    l2[p2] = o2 - sum + inL
    if (++p2 === n2) p2 = 0
    l3[p3] = o3 - sum + inR
    if (++p3 === n3) p3 = 0
    l4[p4] = o4 - sum + inL
    if (++p4 === n4) p4 = 0
    l5[p5] = o5 - sum + inR
    if (++p5 === n5) p5 = 0
    l6[p6] = o6 - sum + inL
    if (++p6 === n6) p6 = 0
    l7[p7] = o7 - sum + inR
    if (++p7 === n7) p7 = 0
    const o = index - outFrom
    if (o >= 0 && o < outLength) {
      outL![o] = outL![o]! + k * (o0 - o2 + o4 - o6)
      outR![o] = outR![o]! + k * (o1 - o3 + o5 - o7)
    }
  }
  positions[0] = p0
  filters[0] = f0
  positions[1] = p1
  filters[1] = f1
  positions[2] = p2
  filters[2] = f2
  positions[3] = p3
  filters[3] = f3
  positions[4] = p4
  filters[4] = f4
  positions[5] = p5
  filters[5] = f5
  positions[6] = p6
  filters[6] = f6
  positions[7] = p7
  filters[7] = f7
  diffusePositions[0] = qA
  diffusePositions[1] = qB
  diffusePositions[2] = qC
  diffusePositions[3] = qD
  state.prePosition = prePosition
}

/** A network at rest, for `reverberateFrom`. */
export const reverbState = (plan: ReverbPlan): ReverbState => freshState(plan)

/**
 * Run the network on from `state` over `count` samples of the send bus from its sample
 * `from`, adding `gain × ` its output into the out arrays at the same index minus
 * `outFrom`. Successive calls over consecutive spans equal one call over them all.
 */
export const reverberateFrom = (
  plan: ReverbPlan,
  state: ReverbState,
  sendL: ArrayLike<number>,
  sendR: ArrayLike<number>,
  from: number,
  count: number,
  outL: Float32Array | Float64Array,
  outR: Float32Array | Float64Array,
  outFrom: number,
  gain: number,
): void => run(plan, state, sendL, sendR, from, count, outL, outR, outFrom, gain)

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
