// SPDX-License-Identifier: Apache-2.0
/** A stochastic auditory texture fitted offline; the carrier is a dense field of hand claps. */
import type { Random } from '../synth/prng'
import { reverbPlan, reverberate } from '../synth/reverb'
import { renderClap } from './clap'
import { CLAP_TYPES } from './claps'
import { mix, noise, svf, type Signal } from './dsp'

export interface AuditoryRecipe {
  kind: 'auditory'
  seconds: number
  /** ERB centre (Hz), Q */
  bands: [number, number][]
  modulation: number[]
  /** Normal quantile positions and measured log-envelope quantiles per auditory band. */
  z: number[]
  quantiles: number[][]
  /** Six common modulation spectra, their band loadings, and independent residual spectra. */
  common: number[][]
  loadings: number[][]
  residual: number[][]
  level: number[]
  gain: number[]
  envelopeScale: number
  carrierDensity: number
  room: number
  roomDb: number
}

function tableAt(values: ArrayLike<number>, position: number): number {
  const i = Math.min(values.length - 1, Math.floor(position))
  const j = Math.min(values.length - 1, i + 1)
  return values[i]! + (values[j]! - values[i]!) * (position - i)
}

/** A Gaussian process with the fitted power in each modulation band, using random phases. */
function modulation(power: number[], edges: number[], n: number, rng: Random): Signal {
  const out = new Float64Array(n)
  let variance = 0
  power.forEach((p, b) => {
    variance += p
    for (let h = 0; h < 4; h++) {
      const f = edges[b]! * (edges[b + 1]! / edges[b]!) ** rng.next()
      const w = (2 * Math.PI * f) / 1000
      const cw = Math.cos(w),
        sw = Math.sin(w)
      const phase = 2 * Math.PI * rng.next()
      let c = Math.cos(phase),
        s = Math.sin(phase)
      const gain = Math.sqrt(p / 2)
      for (let i = 0; i < n; i++) {
        out[i] = out[i]! + gain * c
        const next = c * cw - s * sw
        s = s * cw + c * sw
        c = next
      }
    }
  })
  standardize(out, Math.sqrt(variance))
  return out
}

function standardize(x: Signal, deviation = 1) {
  let mean = 0
  for (const v of x) mean += v / x.length
  let variance = 0
  for (const v of x) variance += (v - mean) ** 2 / x.length
  const gain = deviation / (Math.sqrt(variance) || 1)
  for (let i = 0; i < x.length; i++) x[i] = (x[i]! - mean) * gain
}

/** The dense field supplies phase and contact fine structure; no virtual person's beat is kept. */
function clapField(r: AuditoryRecipe, sr: number, rng: Random): Signal {
  const n = Math.round(r.seconds * sr)
  const field = new Float64Array(n)
  const claps = Array.from({ length: 9 }, (_, i) =>
    renderClap(CLAP_TYPES[i % CLAP_TYPES.length]!, sr, rng).subarray(0, Math.round(0.018 * sr)),
  )
  for (let t = 0; t < r.seconds;) {
    t += -Math.log(1 - rng.next()) / r.carrierDensity
    if (t >= r.seconds) break
    mix(field, claps[Math.floor(rng.next() * claps.length)]!, sr, t, 0.3 + rng.next())
  }
  const left = new Float64Array(n),
    right = new Float64Array(n)
  reverberate(
    reverbPlan({ decay: r.room, preDelayMs: 8, damping: 0.5, wet: 1 }, sr),
    field,
    field,
    left,
    right,
    0,
    10 ** (r.roomDb / 20),
  )
  const air = noise(n, rng)
  for (let i = 0; i < n; i++) field[i] = field[i]! + (left[i]! + right[i]!) / 2 + air[i]! * 0.0001
  return field
}

export function renderApplause(r: AuditoryRecipe, sr: number, rng: Random): Signal {
  const n = Math.round(r.seconds * sr)
  const frames = Math.ceil(r.seconds * 1000) + 1
  const common = r.common.map((p) => modulation(p, r.modulation, frames, rng))
  const field = clapField(r, sr, rng)
  const out = new Float64Array(n)
  r.bands.forEach(([f, q], b) => {
    if (f >= sr * 0.47) return
    const gaussian = modulation(r.residual[b]!, r.modulation, frames, rng)
    for (let k = 0; k < common.length; k++)
      for (let i = 0; i < frames; i++)
        gaussian[i] = gaussian[i]! + common[k]![i]! * r.loadings[b]![k]!
    standardize(gaussian)
    const envelope = new Float64Array(frames)
    const quantiles = r.quantiles[b]!
    for (let i = 0; i < frames; i++) {
      const z = Math.max(r.z[0]!, Math.min(r.z[r.z.length - 1]!, gaussian[i]! * r.envelopeScale))
      let k = 0
      while (k + 1 < r.z.length - 1 && r.z[k + 1]! < z) k++
      const u = (z - r.z[k]!) / (r.z[k + 1]! - r.z[k]!)
      const log = quantiles[k]! + u * (quantiles[k + 1]! - quantiles[k]!)
      envelope[i] = Math.exp(log) * 10 ** ((tableAt(r.level, i / 100) + r.gain[b]!) / 20)
    }
    // Two cascaded bands prevent the close claps' low cavity leaking into high ERB channels.
    const carrier = svf(svf(field, sr, 'band', f, q), sr, 'band', f, q)
    let meanPower = 0
    for (const v of carrier) meanPower += (v * v) / n
    const floor = meanPower * 0.01
    const follow = Math.exp(-1 / (sr * Math.max(0.00125, 0.7 / f)))
    let power = meanPower
    for (let i = 0; i < n; i++) {
      power = follow * power + (1 - follow) * carrier[i]! ** 2
      out[i] =
        out[i]! +
        (carrier[i]! / Math.sqrt(Math.max(floor, power))) * tableAt(envelope, (i / sr) * 1000)
    }
  })
  return out
}
