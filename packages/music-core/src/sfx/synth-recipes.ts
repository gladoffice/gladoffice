// SPDX-License-Identifier: Apache-2.0
/**
 * The six recipes of `insertSynth` (docs/spec/sound-effects.md, Placed and synthesized
 * sounds › Recipes), built from `./dsp`'s blocks. Each takes its parameters with the
 * defaults filled in (`./synth`) and returns raw samples; `renderSynth` brings the peak to 1.
 */
import type { Random } from '../synth/prng'
import { noise, partials, svf, tone, type Signal } from './dsp'
import type { SynthRecipe } from './synth-spec'

/** a recipe's parameters, checked, defaults filled in; derived ones only when given */
export type Resolved = Record<string, unknown>

const sm = (x: number) => {
  const u = Math.min(1, Math.max(0, x))
  return u * u * (3 - 2 * u)
}

/**
 * The shared envelope over `count` frames: a smoothstep rise over `attack`, then
 * e^(−t/decay) (none at 0), with a raised-cosine `release` at the end. Built by recurrence,
 * one multiplication a frame.
 */
function envelope(count: number, rate: number, attack: number, decay: number, release: number) {
  const out = new Float64Array(count)
  const up = Math.round(attack * rate)
  const k = decay > 0 ? Math.exp(-1 / (decay * rate)) : 1
  let level = 1
  for (let i = 0; i < count; i++) {
    if (i < up) out[i] = sm(i / up)
    else {
      out[i] = level
      level *= k
    }
  }
  const fade = Math.min(count, Math.round(release * rate))
  for (let j = 0; j < fade; j++) out[count - 1 - j]! *= 0.5 - 0.5 * Math.cos((Math.PI * j) / fade)
  return out
}

/** `from` → `to` over `seconds`, then held: linear in Hz, or exp / smooth in octaves */
function glide(from: number, to: number, seconds: number, curve: string) {
  return (t: number) => {
    const u = seconds > 0 ? Math.min(1, t / seconds) : 1
    if (curve === 'linear') return from + (to - from) * u
    return from * (to / from) ** (curve === 'smooth' ? sm(u) : u)
  }
}

/** `env` times 1 − depth·(1 − cos 2π f t)/2: a level wobble that starts at full level */
function wobble(env: Float64Array, rate: number, hz: number, depth: number) {
  if (hz > 0 && depth > 0)
    for (let i = 0; i < env.length; i++)
      env[i]! *= 1 - (depth * (1 - Math.cos((2 * Math.PI * hz * i) / rate))) / 2
  return env
}

const n = (p: Resolved, key: string) => p[key] as number
/** the length in seconds: given, else derived */
const lengthOf = (p: Resolved, derived: number) => (p.length as number | undefined) ?? derived
const frames = (seconds: number, rate: number) => Math.max(1, Math.round(seconds * rate))

/** `x` times `env`, in place */
function times(x: Signal, env: Float64Array): Signal {
  for (let i = 0; i < x.length; i++) x[i] = x[i]! * env[i]!
  return x
}

/** `values` (one a frame) read back as a curve of time (`tone` takes curves) */
const curveOf = (values: Float64Array, rate: number) => (t: number) =>
  values[Math.min(values.length - 1, Math.round(t * rate))]!

/** `f` tabulated a frame at a time, as a curve */
const table = (count: number, rate: number, f: (t: number) => number) =>
  curveOf(
    Float64Array.from({ length: count }, (_, i) => f(i / rate)),
    rate,
  )

function renderTone(p: Resolved, rate: number): Signal {
  const decay = n(p, 'decay')
  const total = lengthOf(p, decay > 0 ? n(p, 'attack') + 5 * decay : 1)
  const count = frames(total, rate)
  const freq = n(p, 'freq')
  const to = (p.toFreq as number | undefined) ?? freq
  const move = glide(freq, to, (p.glide as number | undefined) ?? total, p.curve as string)
  const vibHz = n(p, 'vibratoHz')
  const vibCents = n(p, 'vibratoCents')
  const vibrato = vibHz > 0 && vibCents > 0
  const pitch =
    freq === to && !vibrato
      ? () => freq
      : table(count, rate, (t) =>
          vibrato
            ? move(t) * 2 ** ((vibCents / 1200) * Math.sin(2 * Math.PI * vibHz * t))
            : move(t),
        )
  const env = envelope(count, rate, n(p, 'attack'), decay, n(p, 'release'))
  wobble(env, rate, n(p, 'amHz'), n(p, 'amDepth'))
  return tone(count, rate, pitch, curveOf(env, rate), p.harmonics as number[])
}

function renderNoise(p: Resolved, rate: number, rng: Random): Signal {
  const decay = n(p, 'decay')
  const total = lengthOf(p, decay > 0 ? n(p, 'attack') + 5 * decay : 1)
  const count = frames(total, rate)
  const freq = n(p, 'freq')
  const to = (p.toFreq as number | undefined) ?? freq
  const cutoff =
    freq === to
      ? freq
      : glide(freq, to, (p.glide as number | undefined) ?? total, p.curve as string)
  const mode = p.filter as 'band' | 'low' | 'high'
  const x = svf(noise(count, rng), rate, mode, cutoff, n(p, 'q'))
  const env = envelope(count, rate, n(p, 'attack'), decay, n(p, 'release'))
  return times(x, wobble(env, rate, n(p, 'amHz'), n(p, 'amDepth')))
}

function renderPartials(
  p: Resolved,
  rate: number,
  list: [number, number, number][],
  longest: number,
): Signal {
  const count = frames(lengthOf(p, n(p, 'attack') + 5 * longest), rate)
  const x = partials(count / rate, rate, n(p, 'freq'), list)
  return times(x, envelope(count, rate, n(p, 'attack'), 0, n(p, 'release')))
}

function renderPluck(p: Resolved, rate: number): Signal {
  const list = p.partials as [number, number, number][]
  return renderPartials(p, rate, list, Math.max(...list.map((x) => x[2])))
}

function renderBell(p: Resolved, rate: number): Signal {
  const decay = n(p, 'decay')
  const amps = p.amps as number[]
  const list = (p.ratios as number[]).map((r, k): [number, number, number] => [
    r,
    amps[k] ?? 0,
    Math.max(0.001, decay / (1 + 0.35 * k)),
  ])
  return renderPartials(p, rate, list, decay)
}

/** a sine and a noise band, each with its own decay, summed (impact, tick) */
function sineAndNoise(
  p: Resolved,
  rate: number,
  rng: Random,
  pitch: (t: number) => number,
  total: number,
  noiseDecay: number,
): Signal {
  const count = frames(total, rate)
  const attack = n(p, 'attack')
  const release = n(p, 'release')
  const env = envelope(count, rate, attack, n(p, 'decay'), release)
  const body = tone(count, rate, pitch, curveOf(env, rate))
  const level = n(p, 'noiseLevel')
  if (level > 0) {
    const crack = svf(
      svf(noise(count, rng), rate, 'high', n(p, 'noiseLow')),
      rate,
      'low',
      n(p, 'noiseHigh'),
    )
    const shape = envelope(count, rate, attack, noiseDecay, release)
    for (let i = 0; i < count; i++) body[i] = body[i]! + crack[i]! * shape[i]! * level
  }
  return body
}

function renderImpact(p: Resolved, rate: number, rng: Random): Signal {
  const from = n(p, 'freq')
  const to = n(p, 'toFreq')
  const tau = n(p, 'pitchDecay')
  const noiseDecay = n(p, 'noiseDecay')
  const total = lengthOf(p, n(p, 'attack') + 5 * Math.max(n(p, 'decay'), noiseDecay))
  const pitch = table(frames(total, rate), rate, (t) => to + (from - to) * Math.exp(-t / tau))
  return sineAndNoise(p, rate, rng, pitch, total, noiseDecay)
}

function renderTick(p: Resolved, rate: number, rng: Random): Signal {
  const decay = n(p, 'decay')
  const noiseDecay = (p.noiseDecay as number | undefined) ?? decay
  const total = lengthOf(p, Math.max(0.02, n(p, 'attack') + 8 * Math.max(decay, noiseDecay)))
  const freq = n(p, 'freq')
  return sineAndNoise(p, rate, rng, () => freq, total, noiseDecay)
}

export const RENDER: Record<SynthRecipe, (p: Resolved, rate: number, rng: Random) => Signal> = {
  tone: renderTone,
  noise: renderNoise,
  pluck: renderPluck,
  bell: renderBell,
  impact: renderImpact,
  tick: renderTick,
}
