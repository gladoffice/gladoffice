// SPDX-License-Identifier: Apache-2.0
/**
 * One recipe per sound effect (docs/spec/sound-effects.md): a function of the sample rate
 * and the sound's own seeded randomness that returns the raw signal, exactly the listed
 * length. Everything is in seconds and hertz, so a recipe sounds the same at any rate;
 * `finish` (dsp.ts) then gives every sound the same fades and loudness.
 */
import type { Random } from '../synth/prng'
import type { SfxId } from './ids'
import {
  buffer,
  decay,
  hit,
  lowpass,
  mix,
  noise,
  partials,
  shape,
  square,
  svf,
  swell,
  tone,
  type Signal,
} from './dsp'

type Recipe = (sr: number, rng: Random, seconds: number) => Signal

const TAU = 2 * Math.PI

/** a short burst of band-passed noise, `length` seconds, decaying with τ */
function burst(
  sr: number,
  rng: Random,
  length: number,
  fc: number,
  q: number,
  tau: number,
  attack = 0.0005,
): Signal {
  const n = Math.max(1, Math.round(length * sr))
  return shape(svf(noise(n, rng), sr, 'band', fc, q), sr, hit(attack, tau))
}

/** a snare stroke: its drum's tone and the wires' noise */
function snareStroke(sr: number, rng: Random): Signal {
  const n = Math.round(0.16 * sr)
  const out = tone(n, sr, () => 190, hit(0.001, 0.03))
  for (let i = 0; i < n; i++) out[i] = out[i]! * 0.4
  const wires = shape(svf(noise(n, rng), sr, 'high', 1400, 0.8), sr, hit(0.0008, 0.045))
  return mix(out, wires, sr, 0, 0.8)
}

/** a struck metal or bell: partials with their own decays */
const BELL: [number, number, number][] = [
  [1, 1, 0.9],
  [2, 0.3, 0.45],
  [2.76, 0.32, 0.32],
  [5.4, 0.12, 0.16],
  [0.5, 0.12, 1.1],
]

const RECIPES: Record<SfxId, Recipe> = {
  click(sr, rng, s) {
    const out = burst(sr, rng, s, 3200, 1.2, 0.004)
    return mix(
      out,
      tone(out.length, sr, () => 1800, decay(0.006)),
      sr,
      0,
      0.5,
    )
  },

  pop(sr, rng, s) {
    const out = tone(
      Math.round(s * sr),
      sr,
      (t) => 220 + 900 * Math.exp(-t / 0.018),
      hit(0.001, 0.035),
    )
    return mix(
      out,
      shape(svf(noise(out.length, rng), sr, 'high', 2000), sr, decay(0.002)),
      sr,
      0,
      0.3,
    )
  },

  thud(sr, rng, s) {
    const n = Math.round(s * sr)
    const out = tone(n, sr, (t) => 42 + 45 * Math.exp(-t / 0.05), hit(0.002, 0.12), [1, 0.25])
    const body = shape(svf(noise(n, rng), sr, 'low', 220), sr, hit(0.001, 0.04))
    return mix(out, body, sr, 0, 1.5)
  },

  hammer(sr, rng, s) {
    const out = partials(s, sr, 640, [
      [1, 1, 0.18],
      [2.76, 0.6, 0.09],
      [5.4, 0.35, 0.05],
      [8.93, 0.2, 0.03],
    ])
    mix(out, shape(svf(noise(out.length, rng), sr, 'high', 1500), sr, decay(0.004)), sr, 0, 0.8)
    return mix(
      out,
      tone(out.length, sr, () => 110, decay(0.03)),
      sr,
      0,
      0.6,
    )
  },

  laser(sr, _rng, s) {
    const n = Math.round(s * sr)
    const out = new Float64Array(n)
    let carrier = 0
    let modulator = 0
    for (let i = 0; i < n; i++) {
      const t = i / sr
      const f = 250 + 2200 * Math.exp(-t / 0.09)
      const index = 2.5 * Math.exp(-t / 0.15)
      out[i] = Math.sin(carrier + index * Math.sin(modulator)) * Math.exp(-t / 0.16)
      carrier += (TAU * f) / sr
      modulator += (TAU * 1.5 * f) / sr
    }
    return out
  },

  coin(sr, _rng, s) {
    // B5 then E6, the classic pickup
    const step = 0.075
    const out = square(
      Math.round(s * sr),
      sr,
      (t) => (t < step ? 987.77 : 1318.51),
      (t) => 0.5 * (t < step ? 1 : Math.exp(-(t - step) / 0.16)),
    )
    return lowpass(out, sr, 6000)
  },

  success(sr, _rng, s) {
    const out = buffer(s, sr)
    const notes = [523.25, 659.25, 783.99, 1046.5]
    notes.forEach((f, k) => {
      const at = k * 0.075
      const last = k === notes.length - 1
      const n = Math.round((s - at) * sr)
      mix(
        out,
        tone(n, sr, () => f, hit(0.003, last ? 0.45 : 0.22), [1, 0.25, 0.08]),
        sr,
        at,
        0.6,
      )
    })
    return out
  },

  chime(sr, _rng, s) {
    const out = buffer(s, sr)
    // G6, E6, C6, falling
    ;[1567.98, 1318.51, 1046.5].forEach((f, k) => {
      const at = k * 0.2
      mix(out, partials(s - at, sr, f, BELL), sr, at, 0.5)
    })
    return out
  },

  sparkle(sr, rng, s) {
    const out = buffer(s, sr)
    const scale = [0, 2, 4, 7, 9]
    const count = 16
    for (let k = 0; k < count; k++) {
      const at = 0.7 * (k / count) ** 1.3 + 0.03 * rng.next()
      const semis = scale[Math.floor(rng.next() * scale.length)]! + 12 * Math.floor(rng.next() * 2)
      const f = 1046.5 * 2 ** (semis / 12)
      const tau = 0.08 + 0.12 * rng.next()
      const amp = 0.5 + 0.5 * rng.next()
      mix(
        out,
        partials(Math.min(s - at, tau * 6), sr, f, [
          [1, 1, tau],
          [2.76, 0.3, tau / 2],
        ]),
        sr,
        at,
        amp * 0.35,
      )
    }
    const shimmer = shape(svf(noise(out.length, rng), sr, 'high', 6000), sr, swell(0.9, 0.7))
    return mix(out, shimmer, sr, 0, 0.06)
  },

  whoosh(sr, rng, s) {
    const n = Math.round(s * sr)
    const up = (t: number) => Math.sin(Math.PI * Math.min(1, t / s)) ** 1.5
    const out = svf(noise(n, rng), sr, 'band', (t) => 400 + 2600 * up(t), 1.4)
    return shape(out, sr, swell(s, 0.75))
  },

  push(sr, rng, s) {
    const n = Math.round(s * sr)
    const out = svf(noise(n, rng), sr, 'band', (t) => 180 + 500 * Math.sin((Math.PI * t) / s), 1)
    shape(out, sr, swell(s, 0.7))
    const at = 0.32
    return mix(
      out,
      tone(Math.round((s - at) * sr), sr, () => 75, hit(0.003, 0.07)),
      sr,
      at,
      0.6,
    )
  },

  arrow(sr, rng, s) {
    const fly = 0.24
    const out = buffer(s, sr)
    const air = svf(noise(Math.round(fly * sr), rng), sr, 'band', (t) => 900 + 2600 * (t / fly), 2)
    mix(
      out,
      shape(air, sr, (t) => (t / fly) ** 2),
      sr,
      0,
      0.7,
    )
    const n = Math.round((s - fly) * sr)
    const thunk = tone(n, sr, (t) => 120 + 50 * Math.exp(-t / 0.03), hit(0.001, 0.05))
    mix(thunk, burst(sr, rng, s - fly, 1100, 2, 0.012), sr, 0, 0.8)
    mix(
      thunk,
      tone(n, sr, (t) => 330 * (1 + 0.02 * Math.sin(TAU * 25 * t)), hit(0.002, 0.12)),
      sr,
      0,
      0.35,
    )
    return mix(out, thunk, sr, fly)
  },

  wind(sr, rng, s) {
    const n = Math.round(s * sr)
    const [p1, p2, p3] = [rng.next() * TAU, rng.next() * TAU, rng.next() * TAU]
    const centre = (t: number) =>
      380 + 260 * Math.sin(TAU * 0.55 * t + p1) + 160 * Math.sin(TAU * 1.3 * t + p2)
    const base = lowpass(noise(n, rng), sr, 1200)
    const out = svf(base, sr, 'band', centre, 2.5)
    mix(
      out,
      svf(base, sr, 'band', (t) => 2 * centre(t), 8),
      sr,
      0,
      0.3,
    )
    return shape(out, sr, (t) => {
      const attack = Math.min(1, t / 0.5)
      const release = Math.min(1, (s - t) / 0.7)
      const gust = 0.65 + 0.35 * (0.5 + 0.5 * Math.sin(TAU * 0.8 * t + p3))
      return attack * attack * (3 - 2 * attack) * release * gust
    })
  },

  breeze(sr, rng, s) {
    const n = Math.round(s * sr)
    const [p1, p2] = [rng.next() * TAU, rng.next() * TAU]
    const out = lowpass(
      svf(noise(n, rng), sr, 'band', (t) => 1800 + 600 * Math.sin(TAU * 0.7 * t + p1), 0.8),
      sr,
      4000,
    )
    return shape(
      out,
      sr,
      (t) => Math.sin(Math.PI * (t / s)) ** 1.5 * (0.8 + 0.2 * Math.sin(TAU * 1.7 * t + p2)),
    )
  },

  camera(sr, rng, s) {
    const out = buffer(s, sr)
    const click = (f: number) => {
      const length = 0.12
      const n = Math.round(length * sr)
      const c = burst(sr, rng, length, 2800, 1.5, 0.005)
      mix(
        c,
        tone(n, sr, () => f, decay(0.014)),
        sr,
        0,
        0.6,
      )
      return mix(
        c,
        tone(n, sr, () => 220, decay(0.02)),
        sr,
        0,
        0.3,
      )
    }
    mix(out, click(1250), sr, 0)
    return mix(out, click(980), sr, 0.11, 0.85)
  },

  'cash-register'(sr, rng, s) {
    const out = buffer(s, sr)
    const n = Math.round(0.3 * sr)
    const drawer = shape(svf(noise(n, rng), sr, 'low', 600), sr, hit(0.001, 0.05))
    mix(
      drawer,
      tone(n, sr, () => 95, hit(0.002, 0.06)),
      sr,
      0,
      0.5,
    )
    mix(drawer, burst(sr, rng, 0.3, 2500, 3, 0.02), sr, 0, 0.4)
    mix(out, drawer, sr, 0, 0.8)
    const ring: [number, number, number][] = [
      [1, 1, 0.35],
      [2, 0.25, 0.2],
      [2.76, 0.35, 0.15],
      [5.4, 0.1, 0.06],
    ]
    for (const [at, f, amp] of [
      [0.1, 2093, 1],
      [0.13, 2637, 0.8],
      [0.3, 2093, 0.5],
      [0.33, 2637, 0.4],
    ] as const)
      mix(out, partials(s - at, sr, f, ring), sr, at, amp * 0.4)
    return out
  },

  typewriter(sr, rng, s) {
    const out = buffer(s, sr)
    const key = () => {
      const length = 0.08
      const n = Math.round(length * sr)
      const k = burst(sr, rng, length, 2600, 1.3, 0.007)
      mix(
        k,
        tone(n, sr, () => 160, decay(0.02)),
        sr,
        0,
        0.4,
      )
      return mix(
        k,
        tone(n, sr, () => 4200, decay(0.003)),
        sr,
        0,
        0.2,
      )
    }
    for (let t = 0.02; t < 1; t += 0.07 + 0.08 * rng.next())
      mix(out, key(), sr, t, 0.7 + 0.3 * rng.next())
    const bell: [number, number, number][] = [
      [1, 1, 0.28],
      [2.76, 0.4, 0.1],
    ]
    return mix(out, partials(s - 1.12, sr, 2380, bell), sr, 1.12, 0.9)
  },

  'drum-roll'(sr, rng, s) {
    const out = buffer(s, sr)
    const end = 2.2
    let hand = 0
    for (let t = 0; t < end; hand ^= 1) {
      const velocity = (0.25 + 0.75 * (t / end) ** 1.6) * (hand ? 0.9 : 1)
      mix(out, snareStroke(sr, rng), sr, t, velocity * 0.6)
      t += (1 / (20 + 6 * (t / end))) * (0.9 + 0.2 * rng.next())
    }
    const at = 2.25
    const n = Math.round((s - at) * sr)
    mix(out, snareStroke(sr, rng), sr, at, 0.7)
    mix(
      out,
      tone(n, sr, (t) => 50 + 90 * Math.exp(-t / 0.03), hit(0.001, 0.15)),
      sr,
      at,
      0.9,
    )
    const crash = shape(svf(noise(n, rng), sr, 'high', 4000, 0.7), sr, hit(0.001, 0.3))
    const metal = tone(n, sr, () => 3150, hit(0.001, 0.25), [1])
    for (const f of [4230, 5040, 5900, 7300, 8410])
      mix(
        metal,
        tone(n, sr, () => f, hit(0.001, 0.25)),
        sr,
        0,
        0.8,
      )
    mix(crash, svf(metal, sr, 'high', 3000), sr, 0, 0.08)
    return mix(out, crash, sr, at, 0.6)
  },

  applause(sr, rng, s) {
    const out = buffer(s, sr)
    for (let k = 0; k < 18; k++) {
      const rate = 3.2 + 1.8 * rng.next()
      const fc = 900 + 1700 * rng.next()
      const q = 1.2 + rng.next()
      const gain = 0.5 + 0.5 * rng.next()
      for (let t = 0.3 * rng.next(); t < s - 0.05; t += (1 / rate) * (0.9 + 0.2 * rng.next()))
        mix(out, burst(sr, rng, 0.04, fc, q, 0.009), sr, t, gain * 0.5)
    }
    const bed = svf(noise(out.length, rng), sr, 'band', 1500, 0.6)
    mix(out, bed, sr, 0, 0.08)
    return shape(out, sr, (t) => {
      const rise = Math.min(1, t / 0.5)
      const fall = t < 1.9 ? 1 : Math.cos((Math.PI / 2) * Math.min(1, (t - 1.9) / (s - 1.9))) ** 2
      return rise * rise * (3 - 2 * rise) * fall
    })
  },

  boing(sr, rng, s) {
    const n = Math.round(s * sr)
    const out = tone(
      n,
      sr,
      (t) =>
        190 *
        (1 + 0.6 * Math.exp(-t / 0.06)) *
        (1 + 0.1 * Math.sin(TAU * 8.5 * t) * Math.exp(-t / 0.6)),
      hit(0.002, 0.3),
      [1, 0.35, 0.2, 0.1],
    )
    const bright = svf(out, sr, 'low', (t) => 600 + 1900 * Math.exp(-t / 0.15), 2)
    return mix(bright, burst(sr, rng, 0.03, 1500, 1, 0.004), sr, 0, 0.3)
  },

  'record-scratch'(sr, rng, s) {
    const strokes: [number, number, number][] = [
      [0, 0.16, 1],
      [0.16, 0.36, -1.2],
      [0.36, 0.56, 1],
      [0.56, s, -0.6],
    ]
    const speed = (t: number) => {
      for (const [a, b, dir] of strokes)
        if (t >= a && t < b) return dir * Math.sin((Math.PI * (t - a)) / (b - a))
      return 0
    }
    const n = Math.round(s * sr)
    const grit = svf(noise(n, rng), sr, 'band', (t) => 400 + 3000 * Math.abs(speed(t)), 1.5)
    const out = new Float64Array(n)
    let phase = 0
    for (let i = 0; i < n; i++) {
      const v = speed(i / sr)
      const level = Math.abs(v) ** 0.8
      out[i] = (0.6 * (Math.sin(phase) + 0.5 * Math.sin(2.01 * phase)) + 0.8 * grit[i]!) * level
      phase += (TAU * 320 * v) / sr
    }
    return out
  },

  'page-turn'(sr, rng, s) {
    const n = Math.round(s * sr)
    const flick = 0.42
    const rustle = (t: number) => (t < flick ? (t / flick) ** 1.5 : Math.exp(-(t - flick) / 0.06))
    // crackle: short grains at random times, scaled by the rustle
    const grains = new Float64Array(n)
    const k = Math.exp(-1 / (0.003 * sr))
    let g = 0
    for (let i = 0; i < n; i++) {
      if (rng.next() < 250 / sr) g += rng.next() * rustle(i / sr)
      grains[i] = g
      g *= k
    }
    const white = noise(n, rng)
    for (let i = 0; i < n; i++) white[i] = white[i]! * (grains[i]! + 0.1 * rustle(i / sr))
    const out = svf(white, sr, 'high', 2000)
    mix(out, burst(sr, rng, s - flick, 3200, 0.9, 0.035), sr, flick, 0.8)
    return mix(out, burst(sr, rng, s - flick, 900, 1, 0.05), sr, flick, 0.4)
  },
}

/** a sound's raw signal, `seconds` long at `sr` */
export function recipe(id: SfxId, sr: number, rng: Random, seconds: number): Signal {
  const out = RECIPES[id](sr, rng, seconds)
  const n = Math.max(1, Math.round(seconds * sr))
  if (out.length === n) return out
  const exact = new Float64Array(n)
  exact.set(out.subarray(0, n))
  return exact
}
