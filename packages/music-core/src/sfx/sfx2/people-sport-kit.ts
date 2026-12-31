// SPDX-License-Identifier: Apache-2.0
/**
 * People, sport and school sounds (docs/spec/sound-effects.md): struck bodies are damped
 * modes with a soft contact, friction and breath are shaped noise, voices are a glottal
 * pulse with breath through vowel resonances and never say words. Every helper takes one
 * number from the sound's own randomness and draws its noise from a fork, so a sound keeps
 * its gestures at every sample rate.
 */
import { type Random } from '../../synth/prng'
import { renderClap } from '../clap'
import { CLAP_TYPES } from '../claps'
import { buffer, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { between, fork, level, pick, rms, sweep, waver, type Curve, type Mode } from './kit'

/** a vocal tract resonance: Hz, bandwidth in Hz */
type Formant = [number, number]

/** vowels and near-vowels of an adult man (Peterson & Barney's averages, rounded) */
export const AH: Formant[] = [[730, 90], [1090, 110], [2440, 170], [3400, 250]] // prettier-ignore
export const OH: Formant[] = [[520, 80], [860, 100], [2400, 170], [3300, 250]] // prettier-ignore
export const OO: Formant[] = [[310, 70], [800, 100], [2240, 170], [3200, 250]] // prettier-ignore
export const EH: Formant[] = [[560, 80], [1800, 120], [2480, 170], [3500, 250]] // prettier-ignore
export const UH: Formant[] = [[500, 100], [1450, 140], [2500, 200], [3500, 300]] // prettier-ignore

/** `x` through the resonances of a tract, `size` times as high as a man's */
export const tract = (x: Signal, sr: number, formants: Formant[], size = 1): Signal =>
  formants.reduce(
    (y, [f, width]) => (f * size < sr * 0.4 ? svf(y, sr, 'low', f * size, f / width) : y),
    x,
  )

/** breath: noise through a tract; the lips' radiation takes the lows away */
export const breath = (
  sr: number,
  rng: Random,
  seconds: number,
  formants: Formant[],
  amp: Curve,
  size = 1,
): Signal => {
  const air = svf(noise(Math.round(seconds * sr), fork(rng)), sr, 'high', 900)
  return shape(level(tract(air, sr, formants, size)), sr, amp)
}

/** one glottal cycle in 2048 steps: the air that flows, and how fast that changes */
const STEPS = 2048
const FLOW = Float64Array.from({ length: STEPS }, (_, i) => {
  const u = i / STEPS
  if (u < 0.4) return 0.5 - 0.5 * Math.cos((Math.PI * u) / 0.4)
  return u < 0.56 ? Math.cos((Math.PI * (u - 0.4)) / 0.32) : 0
})
const CHANGE = FLOW.map((v, i) => (v - FLOW[(i + STEPS - 1) % STEPS]!) * STEPS * 0.1)

/**
 * What leaves the throat: the derivative of Rosenberg's glottal pulse at `f0`, each cycle a
 * little early or late, plus `airy` of breath, the noise `air`.
 */
function glottis(
  sr: number,
  rng: Random,
  seconds: number,
  f0: Curve,
  amp: Curve,
  airy: Curve,
  air: Signal,
): Signal {
  const cycles = fork(rng)
  const out = buffer(seconds, sr)
  let phase = 0
  let pace = 1
  let force = 1
  let step = 0
  let loud = 0
  let windy = 0
  for (let i = 0; i < out.length; i++) {
    if ((i & 15) === 0) {
      const t = i / sr
      step = f0(t) / sr
      loud = amp(t)
      windy = airy(t)
    }
    const k = Math.floor(phase * STEPS)
    out[i] = loud * force * CHANGE[k]! + windy * air[i]! * (0.4 + 0.6 * FLOW[k]!)
    phase += step * pace
    if (phase >= 1) {
      phase -= 1
      pace = 1 + 0.012 * cycles.gaussian()
      force = 1 + 0.07 * cycles.gaussian()
    }
  }
  return out
}

/**
 * A throat's sound through a mouth. `effort` lifts what lies above 1.2 kHz: a shout closes
 * the cords faster than speech.
 */
const spoken = (x: Signal, sr: number, formants: Formant[], size: number, effort: number) =>
  tract(mix(x, svf(x, sr, 'high', 1200), sr, 0, effort), sr, formants, size)

/** a voice without words, at an RMS of 1 */
export const voice = (
  sr: number,
  rng: Random,
  seconds: number,
  f0: Curve,
  amp: Curve,
  formants: Formant[],
  size: number,
  airy: Curve,
  effort = 0.5,
): Signal => {
  const air = noise(Math.round(seconds * sr), fork(rng))
  return level(spoken(glottis(sr, rng, seconds, f0, amp, airy, air), sr, formants, size, effort))
}

/** one voice of a crowd: when, how long, its pitch, its swell, its breath against that, its strength */
export interface Call {
  at: number
  long: number
  f0: Curve
  amp: Curve
  airy: number | Curve
  gain: number
}

/**
 * `count` shouting voices that share a few mouths ([vowel, size]), voice `i` the mouth
 * `i % mouths.length`: a mouth's filters cost more than the voices, and in a crowd no one
 * hears that they are shared.
 */
export function crowd(
  sr: number,
  rng: Random,
  seconds: number,
  mouths: [Formant[], number][],
  count: number,
  call: (i: number) => Call,
): Signal {
  const out = buffer(seconds, sr)
  const throats = mouths.map(() => buffer(seconds, sr))
  // one breath for all, each voice in another part of it
  const breaths = noise(out.length * 2, fork(rng))
  for (let i = 0; i < count; i++) {
    const { at, long, f0, amp, airy, gain } = call(i)
    const windy = typeof airy === 'number' ? (t: number) => airy * amp(t) : airy
    const air = breaths.subarray(Math.floor((i / count) * out.length))
    const x = level(glottis(sr, rng, long, f0, amp, windy, air))
    mix(throats[i % mouths.length]!, x, sr, at, gain)
  }
  mouths.forEach(([formants, size], k) => {
    const before = rms(throats[k]!)
    const x = spoken(throats[k]!, sr, formants, size, 3)
    // the vowel changes the colour, not the strength
    mix(out, x, sr, 0, before / (rms(x) || 1))
  })
  return out
}

/** `count` claps a second of many hands, no one's beat heard */
export function clapField(
  sr: number,
  rng: Random,
  seconds: number,
  count: number,
  amp: Curve,
): Signal {
  const out = buffer(seconds, sr)
  const pool = Array.from({ length: 6 }, (_, i) => renderClap(CLAP_TYPES[i % 3]!, sr, rng))
  for (let t = 0; ;) {
    t -= Math.log(1 - rng.next()) / count
    if (t >= seconds) return out
    mix(out, pick(rng, pool), sr, t, amp(t) * between(rng, 0.2, 1) ** 2)
  }
}

/** one person's whistle: a nearly pure tone in a little breath */
export function whistle(
  sr: number,
  rng: Random,
  seconds: number,
  f: Curve,
  amp: Curve,
  airy: number,
) {
  const bend = waver(rng, 0.004)
  const x = tone(Math.round(seconds * sr), sr, (t) => f(t) * bend(t), amp, [1, 0.06, 0.02])
  return mix(x, sweep(sr, rng, seconds, f, 9, amp), sr, 0, airy)
}

/** the air inside a ball of `radius` metres: its first three modes */
export const ballAir = (radius: number, amp: number, tau: number): Mode[] =>
  [2.08, 3.34, 4.49].map((k, i) => [
    (k * 343) / (2 * Math.PI * radius),
    amp / (1 + i * 0.9),
    tau / (1 + i * 0.5),
  ])
