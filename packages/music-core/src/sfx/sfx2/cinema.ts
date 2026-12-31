// SPDX-License-Identifier: Apache-2.0
/**
 * Film and video sounds (docs/spec/sound-effects.md): transitions, trailer sounds and
 * science fiction. A loop here is periodic by construction instead of crossfaded: every
 * frequency in it is a whole number of cycles per loop (`grid`), its events wrap round the
 * end (`mixRound`), and its filters and room run over two rounds and keep the second (`around`).
 */
import type { Random } from '../../synth/prng'
import {
  buffer,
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
} from '../dsp'
import type { Sfx1Category, Sfx1Module, Sfx1Recipe } from '../sfx1/types'

const TAU = 2 * Math.PI
type Curve = (t: number) => number

const SAW = Array.from({ length: 70 }, (_, k) => 1 / (k + 1))
/** a dull, hollow wave: a saw already low-passed near its fourth harmonic */
const DULL = [1, 0.5, 0.3, 0.16, 0.08, 0.04]

const clamp01 = (u: number) => Math.min(1, Math.max(0, u))
/** 0 → 1 between `from` and `to`, with level ends */
const ramp = (t: number, from: number, to: number) => {
  const u = clamp01((t - from) / (to - from))
  return u * u * (3 - 2 * u)
}
const between = (rng: Random, low: number, high: number) => low + (high - low) * rng.next()

function drive(x: Signal, gain: number): Signal {
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(gain * x[i]!)
  return x
}

/** lets the last `length` seconds die away */
function release(x: Signal, sr: number, length: number): Signal {
  const end = x.length / sr
  return shape(x, sr, (t) => 1 - ramp(t, end - length, end))
}

/** a random control signal of unit RMS that moves at about `rate` Hz */
function drift(n: number, sr: number, rng: Random, rate: number): Signal {
  const x = lowpass(lowpass(noise(n, rng), sr, rate), sr, rate)
  let sum = 0
  for (const v of x) sum += v * v
  const k = 1 / Math.sqrt(sum / n)
  return x.map((v) => v * k)
}

/** noise in one band, with a level that follows `amp` */
const air = (n: number, sr: number, rng: Random, centre: number | Curve, q: number, amp: Curve) =>
  shape(svf(noise(n, rng), sr, 'band', centre, q), sr, amp)

/** a short burst of noise around `f` */
const burst = (sr: number, rng: Random, f: number, tau: number, q = 0.8) =>
  air(Math.round(tau * 8 * sr), sr, rng, f, q, hit(0.0006, tau))

/** two solid parts meeting: a few inharmonic modes over `f` and the noise of the contact */
function clunk(sr: number, rng: Random, f: number, tau: number, contact = 0.6): Signal {
  const out = partials(tau * 7, sr, f, [
    [1, 0.8, tau],
    [2.32, 0.5, tau * 0.7],
    [4.9, 0.3, tau * 0.45],
    [8.1, 0.18, tau * 0.3],
  ])
  mix(out, burst(sr, rng, Math.min(5200, f * 8), Math.min(0.008, tau * 0.3)), sr, 0, contact)
  return out
}

/** a struck low body: its pitch falls from `f + bend` to `f` */
const boom = (
  seconds: number,
  sr: number,
  f: number,
  bend: number,
  bendTau: number,
  tau: number,
  amps = DULL,
) =>
  tone(
    Math.round(seconds * sr),
    sr,
    (t) => f + bend * Math.exp(-t / bendTau),
    hit(0.004, tau),
    amps,
  )

/** `x` in a room: two all-passes, then eight damped delay lines fed back through each other */
function room(x: Signal, sr: number, seconds: number, damp: number, wet: number): Signal {
  let sent = x
  for (const ms of [5.3, 8.9]) {
    const d = Math.round((ms / 1000) * sr)
    const from = sent
    const y = new Float64Array(x.length)
    for (let i = 0; i < y.length; i++)
      y[i] = -0.6 * from[i]! + (i >= d ? from[i - d]! + 0.6 * y[i - d]! : 0)
    sent = y
  }
  const lines = [23.4, 30.1, 34.5, 42.4, 46.6, 52.4, 61.5, 68.9].map(
    (ms) => new Float64Array(Math.round((ms / 1000) * sr)),
  )
  const gains = lines.map((line) => 10 ** ((-3 * line.length) / sr / seconds))
  const a = 1 - Math.exp((-TAU * damp) / sr)
  const low = new Float64Array(8)
  const out = new Float64Array(x.length)
  for (let i = 0; i < x.length; i++) {
    let sum = 0
    let heard = 0
    for (let k = 0; k < 8; k++) {
      const v = lines[k]![i % lines[k]!.length]!
      low[k] = low[k]! + a * (v - low[k]!)
      sum += low[k]!
      heard += k % 2 ? -v : v
    }
    for (let k = 0; k < 8; k++)
      lines[k]![i % lines[k]!.length] = sent[i]! + gains[k]! * (low[k]! - sum / 4)
    out[i] = x[i]! + wet * 0.35 * heard
  }
  return out
}

/** the nearest frequency with a whole number of cycles in the loop */
const grid = (f: number, seconds: number) => Math.round(f * seconds) / seconds

/** what a filter makes of a loop that has been running for ever */
function around(x: Signal, run: (twice: Signal) => Signal): Signal {
  const twice = new Float64Array(x.length * 2)
  twice.set(x)
  twice.set(x, x.length)
  return run(twice).slice(x.length)
}

function mixRound(out: Signal, src: Signal, sr: number, at: number, gain: number): void {
  const start = Math.round(at * sr)
  for (let i = 0; i < src.length; i++) {
    const j = (start + i) % out.length
    out[j] = out[j]! + src[i]! * gain
  }
}

const loopAir = (
  n: number,
  sr: number,
  rng: Random,
  mode: 'low' | 'band' | 'high',
  f: number | Curve,
  q: number,
) => around(noise(n, rng), (x) => svf(x, sr, mode, f, q))

// ── transitions ────────────────────────────────────────────────────────

const paperSwipe: Sfx1Recipe = (sr, rng, s) => {
  const out = buffer(s, sr)
  const n = out.length
  const speed = swell(0.56, 0.8)
  // fibres catch and let go: the friction is rough, not a smooth hiss
  const fibres = drift(n, sr, rng, 110)
  const rub = svf(noise(n, rng), sr, 'high', 1100)
  mix(
    out,
    svf(rub, sr, 'band', (t) => 2300 + 3600 * speed(t), 0.6),
    sr,
  )
  mix(out, svf(rub, sr, 'band', 1450, 3), sr, 0, 0.35)
  for (let i = 0; i < n; i++)
    out[i] = out[i]! * speed(i / sr) * (0.35 + 0.65 * Math.abs(fibres[i]!))
  // the sheet leaves the pile and snaps straight
  mix(out, burst(sr, rng, 3400, 0.011), sr, 0.5, 0.9)
  mix(out, burst(sr, rng, 720, 0.018, 2), sr, 0.503, 0.8)
  return out
}

const filmBurn: Sfx1Recipe = (sr, rng, s) => {
  const out = buffer(s, sr)
  const n = out.length
  // the claw at 24 pictures a second, slowing until the film sticks
  for (let at = 0.01, gap = 1 / 24; at < 0.72; at += gap, gap *= 1.09) {
    mix(out, clunk(sr, rng, between(rng, 520, 560), 0.007, 1), sr, at, 0.9)
    mix(out, burst(sr, rng, 2600, 0.005), sr, at + gap * 0.45, 0.6)
  }
  const boil = drift(n, sr, rng, 45)
  const flicker = drift(n, sr, rng, 8)
  const sizzle = svf(noise(n, rng), sr, 'high', 3600)
  const flame = svf(noise(n, rng), sr, 'low', 330, 0.9)
  for (let i = 0; i < n; i++) {
    const heat = ramp(i / sr, 0.45, 1.15) * (1 - ramp(i / sr, 1.45, s))
    const hiss = 0.3 * sizzle[i]! * Math.abs(boil[i]!)
    out[i] = out[i]! + heat * (hiss + 1.5 * flame[i]! * (1 + 0.45 * flicker[i]!))
  }
  for (let k = 0; k < 70; k++) {
    const at = 0.5 + 1.35 * rng.next() ** 0.8
    const pop = burst(sr, rng, between(rng, 900, 5200), between(rng, 0.001, 0.004), 1.5)
    mix(out, pop, sr, at, between(rng, 0.2, 1.1))
  }
  return drive(out, 0.9)
}

const lightLeak: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const out = buffer(s, sr)
  for (const ratio of [1, 1.25, 1.5, 2, 2.25, 2.5, 3, 4, 4.5, 6]) {
    for (let twin = 0; twin < 2; twin++) {
      const f = 880 * ratio * between(rng, 0.996, 1.004)
      const rate = between(rng, 3, 9)
      const from = twin * between(rng, 0, 0.45)
      const phase = between(rng, 0, TAU)
      const glow = swell(s - from, 0.5)
      const amp = 0.5 / ratio ** 0.45
      const level = (t: number) =>
        amp * glow(t) * (0.55 + 0.45 * Math.sin(TAU * rate * t + phase)) ** 2
      mix(
        out,
        tone(n, sr, (t) => f * (1 + 0.012 * (t / s)), level),
        sr,
        from,
      )
    }
  }
  mix(
    out,
    air(n, sr, rng, (t) => 4200 + 4200 * (t / s), 1.2, swell(s, 0.55)),
    sr,
    0,
    0.55,
  )
  return release(room(out, sr, 1.8, 7000, 0.6), sr, 0.35)
}

const tapeRewind: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const stop = s - 0.14
  const speed = (t: number) => 0.25 + 0.75 * ramp(t, 0.03, 0.4) - 0.6 * ramp(t, stop - 0.16, stop)
  const running = (t: number) => ramp(t, 0.02, 0.06) * (1 - ramp(t, stop - 0.03, stop))
  const at = (t: number) => Math.min(n - 1, Math.round(t * sr))
  const out = buffer(s, sr)
  // what is on the tape goes by many times too fast: syllables become a twitter
  for (const [f, level] of [
    [2300, 0.5],
    [3500, 0.35],
  ] as const) {
    const melody = drift(n, sr, rng, 14)
    const syllables = drift(n, sr, rng, 20)
    const pitch = (t: number) => f * speed(t) * 2 ** (0.35 * melody[at(t)]!)
    const voice = (t: number) => level * running(t) * clamp01(0.45 + 0.7 * syllables[at(t)]!)
    mix(out, tone(n, sr, pitch, voice, [1, 0.45, 0.3, 0.12]), sr)
  }
  mix(
    out,
    tone(n, sr, (t) => 310 * speed(t), running, DULL),
    sr,
    0,
    0.16,
  )
  mix(
    out,
    air(n, sr, rng, (t) => 5200 * speed(t), 0.7, running),
    sr,
    0,
    0.35,
  )
  mix(out, clunk(sr, rng, 260, 0.02), sr, 0.003, 0.9)
  mix(out, clunk(sr, rng, 210, 0.026), sr, stop, 1.1)
  return out
}

/** plays a tape at `speed(t)`: `note(position)` is the frequency on it, `level` its loudness */
function tape(
  n: number,
  sr: number,
  speed: Curve,
  note: Curve,
  level: (position: number, speed: number) => number,
  amps: number[],
): Signal {
  const position = new Float64Array(n)
  for (let i = 1; i < n; i++) position[i] = position[i - 1]! + speed(i / sr) / sr
  const at = (t: number) => position[Math.min(n - 1, Math.round(t * sr))]!
  return tone(
    n,
    sr,
    (t) => note(at(t)) * speed(t),
    (t) => level(at(t), speed(t)),
    amps,
  )
}

const tapeStop: Sfx1Recipe = (sr, _rng, s) => {
  const n = Math.round(s * sr)
  const speed = (t: number) => (1 - clamp01((t - 0.2) / (s - 0.24))) ** 1.5
  const out = buffer(s, sr)
  const pulse = (p: number, v: number) => (0.45 + 0.55 * Math.exp(-(p % 0.2) / 0.07)) * v ** 0.45
  for (const f of [110, 220.6, 277.2, 329.6, 440.9])
    mix(
      out,
      tape(n, sr, speed, () => f, pulse, SAW),
      sr,
      0,
      f < 120 ? 0.5 : 0.28,
    )
  return svf(out, sr, 'low', (t) => 90 + 5200 * speed(t), 0.8)
}

const fastForward: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const stop = s - 0.12
  const speed = (t: number) => 1 + 3.8 * ramp(t, 0.3, 1.2) - 4.1 * ramp(t, stop - 0.09, stop)
  const notes = [196, 247, 294, 392, 330, 294, 247, 220]
  const running = (t: number) => ramp(t, 0.01, 0.03) * (1 - ramp(t, stop - 0.02, stop))
  const beat = (p: number) => Math.exp(-(p % 0.13) / 0.06)
  const note = (p: number) => notes[Math.floor(p / 0.13) % 8]!
  const tune = tape(n, sr, speed, note, beat, [1, 0.6, 0.4, 0.25, 0.15, 0.1])
  const chord = tape(
    n,
    sr,
    speed,
    () => 98,
    (p) => 0.5 + 0.5 * beat(p),
    SAW.slice(0, 14),
  )
  const out = shape(mix(tune, chord, sr, 0, 0.4), sr, running)
  mix(
    out,
    air(n, sr, rng, (t) => 900 + 700 * speed(t), 0.8, running),
    sr,
    0,
    0.3,
  )
  mix(out, clunk(sr, rng, 330, 0.014), sr, 0.002, 0.8)
  mix(out, clunk(sr, rng, 240, 0.022), sr, stop, 1.1)
  return out
}

const shutterWipe: Sfx1Recipe = (sr, rng, s) => {
  const out = buffer(s, sr)
  mix(out, air(out.length, sr, rng, 2900, 0.8, swell(0.46, 1.3)), sr, 0, 0.25)
  // thin metal slats fall on each other, each a little shorter than the last
  for (let k = 0, at = 0.012; k < 11; k++, at += 0.047 - 0.0018 * k) {
    const slat = partials(0.12, sr, 1180 * 1.05 ** k * between(rng, 0.98, 1.02), [
      [1, 0.5, 0.016],
      [2.76, 0.35, 0.01],
      [5.4, 0.2, 0.006],
    ])
    mix(slat, burst(sr, rng, 4300, 0.003), sr, 0, 0.8)
    mix(out, slat, sr, at, 0.5 + 0.045 * k)
  }
  mix(out, clunk(sr, rng, 300, 0.028, 1), sr, 0.468, 1.3)
  return out
}

const whipPan: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const cut = 0.29
  const rush = (t: number) => (t < cut ? (t / cut) ** 2.6 : Math.exp(-(t - cut) / 0.017))
  const out = air(n, sr, rng, (t) => 650 + 4600 * clamp01(t / cut) ** 2, 1.1, rush)
  mix(
    out,
    air(n, sr, rng, (t) => 240 + 500 * clamp01(t / cut), 1.4, rush),
    sr,
    0,
    0.8,
  )
  mix(out, burst(sr, rng, 2200, 0.007), sr, cut - 0.004, 0.9)
  return out
}

const zoomIn: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const end = 0.62
  const near = (t: number) =>
    t < end ? (0.08 + (0.92 * t) / end) ** 1.5 : Math.exp(-(t - end) / 0.02)
  const out = tone(n, sr, (t) => 150 * 2 ** (2.6 * (t / end) ** 1.4), near, DULL)
  shape(out, sr, () => 0.5)
  mix(
    out,
    air(n, sr, rng, (t) => 420 * 2 ** (3.6 * clamp01(t / end)), 1.3, near),
    sr,
    0,
    0.9,
  )
  mix(out, boom(0.2, sr, 82, 70, 0.02, 0.05), sr, end, 0.9)
  return out
}

const zoomOut: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const away = (t: number) => ramp(t, 0, 0.03) * Math.exp(-t / 0.27) * (1 - ramp(t, s - 0.25, s))
  const out = tone(
    n,
    sr,
    (t) => 105 + 860 * Math.exp(-t / 0.2),
    (t) => 0.55 * away(t),
    DULL,
  )
  mix(
    out,
    air(n, sr, rng, (t) => 260 + 5200 * Math.exp(-t / 0.19), 1.3, away),
    sr,
    0,
    0.9,
  )
  return room(out, sr, 0.7, 3000, 0.35)
}

const underwaterPass: Sfx1Recipe = (sr, rng, s) => {
  const out = buffer(s, sr)
  const n = out.length
  const pass = swell(s, 0.65)
  const churn = drift(n, sr, rng, 7)
  const water = svf(
    svf(noise(n, rng), sr, 'low', (t) => 170 + 420 * pass(t), 0.8),
    sr,
    'low',
    700,
  )
  for (let i = 0; i < n; i++) out[i] = 1.7 * water[i]! * pass(i / sr) * (1 + 0.35 * churn[i]!)
  // a bubble rings at 3.26 m/s over its radius (Minnaert) and climbs in pitch as it rises
  for (let k = 0; k < 34; k++) {
    const at = 0.2 + (s - 0.6) * ((rng.next() + rng.next()) / 2)
    const f = 3.26 / between(rng, 0.0024, 0.011)
    const tau = between(rng, 0.018, 0.05)
    const ring = tone(Math.round(tau * 6 * sr), sr, (t) => f * (1 + 5 * t), hit(0.004, tau))
    mix(out, ring, sr, at, between(rng, 0.08, 0.3))
  }
  return svf(out, sr, 'low', 1900)
}

const spin: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const near = new Float64Array(n)
  const pace = swell(s, 1.15)
  let angle = -Math.PI
  for (let i = 0; i < n; i++) {
    near[i] = 0.5 + 0.5 * Math.cos(angle)
    angle += (TAU * (3.5 + 9 * pace(i / sr))) / sr
  }
  const at = (t: number) => near[Math.min(n - 1, Math.round(t * sr))]!
  const whole = swell(s, 0.75)
  const swing = (t: number) => whole(t) * (0.08 + at(t) ** 1.7)
  const out = air(n, sr, rng, (t) => 420 * 2 ** (2.4 * at(t)), 1.4, swing)
  mix(
    out,
    air(n, sr, rng, 210, 1, (t) => whole(t) * (0.2 + 0.8 * at(t))),
    sr,
    0,
    0.7,
  )
  return out
}

const slideLock: Sfx1Recipe = (sr, rng, s) => {
  const out = buffer(s, sr)
  const n = out.length
  const end = 0.34
  const rough = drift(n, sr, rng, 160)
  const rail = svf(noise(n, rng), sr, 'band', (t) => 1100 + 1500 * clamp01(t / end), 1.6)
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const moving = ramp(t, 0, 0.05) * (1 - ramp(t, end - 0.015, end))
    out[i] = 0.75 * rail[i]! * moving * (0.3 + 0.7 * Math.abs(rough[i]!))
  }
  mix(out, clunk(sr, rng, 270, 0.024, 0.9), sr, end, 1.1)
  mix(out, clunk(sr, rng, 880, 0.013, 0.9), sr, end + 0.085, 0.8)
  const ring = partials(0.2, sr, 2350, [
    [1, 0.12, 0.05],
    [1.52, 0.07, 0.035],
  ])
  return mix(out, ring, sr, end + 0.087)
}

const bassDrop: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const fall = (t: number) => 33 + 165 * Math.exp(-t / 0.5)
  const out = drive(tone(n, sr, fall, hit(0.006, 1.2), [1, 0.4, 0.25, 0.12, 0.06]), 1.7)
  const wash = air(n, sr, rng, (t) => 160 + 3200 * Math.exp(-t / 0.3), 0.8, hit(0.004, 0.32))
  mix(out, wash, sr, 0, 0.55)
  mix(out, burst(sr, rng, 2000, 0.008), sr, 0, 0.5)
  return release(out, sr, 0.7)
}

// ── trailer ────────────────────────────────────────────────────────────

const braam: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const mass = buffer(s, sr)
  // low brass in octaves and fifths, with a semitone rub on top
  for (const [ratio, level] of [
    [1, 0.7],
    [2, 0.8],
    [2, 0.8],
    [3, 0.5],
    [4, 0.45],
    [4, 0.45],
    [4.238, 0.25],
    [6, 0.22],
  ] as const) {
    const f = 36.71 * ratio * between(rng, 0.995, 1.005)
    const late = between(rng, 0, 0.03)
    const bend = (t: number) => f * (1 - 0.03 * Math.exp(-t / 0.05) - 0.02 * ramp(t, 1.4, s))
    // the filter below lets nothing over 6 kHz through
    const amps = SAW.slice(0, Math.ceil(6000 / f))
    mix(
      mass,
      tone(n, sr, bend, () => level, amps),
      sr,
      late,
    )
  }
  const blow = (t: number) => ramp(t, 0, 0.09) * (t < 0.9 ? 1 : Math.exp(-(t - 0.9) / 0.6))
  // louder brass is brighter: the filter opens and shuts with the breath
  const open = (t: number) => 130 + 2300 * blow(t) * (0.6 + 0.4 * Math.exp(-t / 0.3))
  const brass = svf(mass, sr, 'low', open, 1.2)
  shape(brass, sr, (t) => blow(t) * (1 + 0.28 * Math.sin(TAU * 24 * t) * Math.exp(-t / 0.7)))
  drive(brass, 0.9)
  return release(room(brass, sr, 2.6, 2600, 0.5), sr, 0.9)
}

const trailerHit: Sfx1Recipe = (sr, rng, s) => {
  const out = buffer(s, sr)
  mix(out, boom(s, sr, 47, 60, 0.03, 0.7), sr, 0, 0.8)
  mix(out, boom(0.9, sr, 88, 60, 0.02, 0.16), sr, 0.004, 0.8)
  mix(out, boom(0.7, sr, 141, 70, 0.018, 0.1), sr, 0.013, 0.6)
  mix(out, burst(sr, rng, 520, 0.09), sr, 0, 2.8)
  mix(out, burst(sr, rng, 2600, 0.022), sr, 0, 1.6)
  drive(out, 1.4)
  return release(room(out, sr, 4.5, 3800, 1.1), sr, 0.6)
}

const subBoom: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const fall = (t: number) => 31 + 36 * Math.exp(-t / 0.22)
  const out = tone(n, sr, fall, hit(0.018, 0.75), [1, 0.7, 0.5, 0.4, 0.3, 0.2])
  mix(out, shape(svf(noise(n, rng), sr, 'low', 130), sr, hit(0.05, 0.7)), sr, 0, 1.1)
  mix(out, burst(sr, rng, 260, 0.03, 1), sr, 0.004, 0.7)
  return release(drive(out, 2), sr, 0.9)
}

const metalHit: Sfx1Recipe = (sr, rng, s) => {
  const modes: [number, number, number][] = []
  // a free steel plate, 1 to 1.3: its modes crowd together towards the top
  for (let m = 0; m < 9; m++) {
    for (let k = 0; k < 9; k++) {
      const ratio = (m + 0.5) ** 2 + 0.59 * (k + 0.5) ** 2
      if (m + k > 0)
        modes.push([ratio, between(rng, 0.1, 0.5) / ratio ** 0.25, 1.7 / ratio ** 0.36])
    }
  }
  const out = partials(s, sr, 96, modes)
  mix(out, burst(sr, rng, 3200, 0.012), sr, 0, 2.2)
  mix(out, boom(0.5, sr, 74, 50, 0.02, 0.09), sr, 0, 1.2)
  drive(out, 0.5)
  return release(room(out, sr, 2.4, 6000, 0.4), sr, 0.6)
}

const tickingTensionLoop: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const dry = buffer(s, sr)
  for (let k = 0; k < s * 4; k++) {
    const tick = partials(0.1, sr, k % 4 === 0 ? 1900 : 1450, [
      [1, 0.5, 0.012],
      [1.71, 0.3, 0.009],
      [3.3, 0.2, 0.005],
    ])
    mix(tick, burst(sr, rng, 4200, 0.003), sr, 0, 0.9)
    // the join falls midway between two ticks
    mixRound(dry, tick, sr, 0.125 + k * 0.25, k % 2 === 0 ? 1.2 : 0.4)
  }
  for (let k = 0; k < s; k++) mixRound(dry, boom(0.7, sr, 52, 30, 0.03, 0.14), sr, 0.125 + k, 0.6)
  const out = around(dry, (x) => room(x, sr, 1.2, 3500, 0.4))
  for (const [f, turns] of [
    [73.4, 1],
    [77.8, 2],
    [146.8, 1],
    [220, 3],
  ] as const) {
    const breathe = (t: number) => 1 - 0.5 * Math.cos((TAU * turns * t) / s)
    mix(
      out,
      tone(n, sr, () => grid(f, s), breathe, DULL),
      sr,
      0,
      0.09,
    )
  }
  return out
}

const heartbeatBuild: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const out = buffer(s, sr)
  for (let at = 0.01, gap = 0.78; at < s - 0.12; at += gap, gap *= 0.84) {
    const u = at / s
    for (const [late, f, level] of [
      [0, 56, 1],
      [gap * 0.31, 72, 0.7],
    ] as const) {
      const beat = boom(0.35, sr, f, 45, 0.02, 0.055, [1, 0.45, 0.3, 0.2 * u, 0.15 * u])
      mix(beat, burst(sr, rng, 240 + 500 * u, 0.014), sr, 0.002, 0.5 + 0.7 * u)
      mix(out, beat, sr, at + late, level * (0.4 + 0.6 * u))
    }
  }
  const grow = (t: number) => (t / s) ** 2.2
  for (const f of [98, 103.8, 196.5])
    mix(
      out,
      tone(n, sr, (t) => f * 2 ** (0.5 * (t / s) ** 2), grow, DULL),
      sr,
      0,
      0.2,
    )
  mix(
    out,
    air(n, sr, rng, (t) => 500 + 2600 * grow(t), 1, grow),
    sr,
    0,
    0.35,
  )
  return release(room(out, sr, 0.8, 2500, 0.25), sr, 0.06)
}

const stringRiser: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const desk = buffer(s, sr)
  for (let k = 0; k < 12; k++) {
    // a cluster of semitones, every player sliding at a slightly different pace
    const f = 220 * 2 ** ((k % 6) / 12) * between(rng, 0.996, 1.004)
    const climb = between(rng, 1.7, 2.1)
    const pace = between(rng, 1.2, 1.6)
    const vibrato = between(rng, 5.2, 6.6)
    const bow = between(rng, 11.5, 14)
    const phase = between(rng, 0, TAU)
    const slide = (t: number) =>
      f * 2 ** (climb * (t / s) ** pace + 0.013 * Math.sin(TAU * vibrato * t + phase))
    const tremolo = (t: number) => 0.62 + 0.38 * Math.sin(TAU * bow * t + 2 * phase)
    mix(desk, tone(n, sr, slide, tremolo, SAW.slice(0, 24)), sr)
  }
  mix(desk, noise(n, rng), sr, 0, 0.35)
  // the box's air and wood resonances and the bridge's broad hill
  const out = svf(svf(desk, sr, 'high', 230), sr, 'low', 2600).map((v) => 0.35 * v)
  for (const [f, q, level] of [
    [290, 5, 0.6],
    [470, 5, 0.7],
    [1050, 2.5, 0.5],
    [2700, 1.3, 0.8],
  ] as const)
    mix(out, svf(desk, sr, 'band', f, q), sr, 0, level)
  shape(out, sr, (t) => 0.06 + 0.94 * (t / s) ** 1.5)
  return release(room(out, sr, 1.4, 5000, 0.35), sr, 0.05)
}

const whooshHit: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const at = 0.75
  const rush = (t: number) => (t < at ? 0.06 + 0.94 * (t / at) ** 2.4 : Math.exp(-(t - at) / 0.02))
  const out = air(n, sr, rng, (t) => 260 * 2 ** (4 * clamp01(t / at) ** 1.3), 1, rush)
  const blow = boom(1.2, sr, 56, 90, 0.022, 0.24)
  mix(blow, boom(0.6, sr, 118, 80, 0.016, 0.09), sr, 0.002, 0.7)
  mix(blow, burst(sr, rng, 1900, 0.02), sr, 0, 1.6)
  mix(out, drive(blow, 1.3), sr, at, 1.1)
  return release(room(out, sr, 1.5, 3200, 0.45), sr, 0.5)
}

const silenceDrop: Sfx1Recipe = (sr, rng, s) => {
  const cut = 1.45
  // a struck chord and its room, turned round: it breathes in and stops dead
  const strike = buffer(cut, sr)
  for (const f of [146.8, 220, 293.7, 349.2, 587.3])
    mix(
      strike,
      tone(strike.length, sr, () => f, hit(0.002, 0.3), SAW.slice(0, 9)),
      sr,
      0,
      0.3,
    )
  mix(strike, burst(sr, rng, 3400, 0.12), sr, 0, 0.8)
  const breath = release(room(strike, sr, 2.6, 5500, 0.9), sr, 0.1).reverse()
  shape(breath, sr, (t) => 1 - ramp(t, cut - 0.008, cut))
  const out = mix(buffer(s, sr), breath, sr)
  // the silence is the effect; one low note answers it
  const fall = drive(boom(s - cut - 0.33, sr, 41, 34, 0.12, 0.3), 1.3)
  mix(out, fall, sr, cut + 0.33, 0.8)
  return release(out, sr, 0.35)
}

const droneDarkLoop: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const out = buffer(s, sr)
  for (const [f, level, turns] of [
    [41.2, 0.5, 1],
    [41.5, 0.5, 2],
    [61.75, 0.35, 1],
    [82.4, 0.3, 3],
    [87.3, 0.2, 2],
    [123.6, 0.3, 1],
    [174.6, 0.25, 3],
  ] as const) {
    const phase = between(rng, 0, TAU)
    const breathe = (t: number) => 0.65 + 0.35 * Math.sin((TAU * turns * t) / s + phase)
    const voice = tone(n, sr, () => grid(f, s), breathe, [1, 0.6, 0.45, 0.3, 0.2, 0.12, 0.07, 0.04])
    // each voice starts somewhere else in its cycle, or all would be steepest at the join
    mixRound(out, voice, sr, between(rng, 0, s), level)
  }
  const wander = (t: number) => 260 * 2 ** (0.6 * Math.sin((TAU * t) / s))
  mix(out, loopAir(n, sr, rng, 'band', wander, 1.6), sr, 0, 0.7)
  // far metal singing in the draught
  for (const f of [466, 739, 1108]) {
    const gust = (t: number) => 1 - Math.cos((TAU * t) / s + f)
    mix(out, shape(loopAir(n, sr, rng, 'band', f, 45), sr, gust), sr, 0, 0.8)
  }
  return around(out, (x) => room(x, sr, 3, 2000, 0.5))
}

// ── science fiction ────────────────────────────────────────────────────

const spaceshipHumLoop: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const out = buffer(s, sr)
  const throb = (t: number) => 0.85 + 0.15 * Math.sin((TAU * 3 * t) / s)
  const engine = [0.6, 0.7, 0.4, 0.45, 0.2, 0.22, 0.1, 0.12]
  // both engines are somewhere inside their cycles at the join, not at the steepest point
  mixRound(
    out,
    tone(n, sr, () => grid(54, s), throb, engine),
    sr,
    1.303,
    0.5,
  )
  mixRound(
    out,
    tone(n, sr, () => grid(108.5, s), throb, [0.5, 0.3, 0.15, 0.1]),
    sr,
    2.711,
    0.5,
  )
  mix(
    out,
    tone(
      n,
      sr,
      () => grid(655, s),
      () => 0.035,
      [1, 0.5],
    ),
    sr,
  )
  mix(
    out,
    tone(
      n,
      sr,
      () => grid(657.5, s),
      () => 0.03,
    ),
    sr,
  )
  mix(out, loopAir(n, sr, rng, 'low', 520, 0.7), sr, 0, 0.5)
  mix(out, loopAir(n, sr, rng, 'band', 1700, 0.6), sr, 0, 0.22)
  return out
}

const airlockDoor: Sfx1Recipe = (sr, rng, s) => {
  const out = buffer(s, sr)
  const n = out.length
  mix(out, clunk(sr, rng, 190, 0.035, 0.8), sr, 0.004, 1)
  // air rushes out through a gap and thins as the pressures meet
  const vent = (t: number) => ramp(t, 0.03, 0.06) * Math.exp(-Math.max(0, t - 0.06) / 0.3)
  mix(out, shape(svf(noise(n, rng), sr, 'high', 2400), sr, vent), sr, 0, 0.55)
  mix(
    out,
    air(n, sr, rng, (t) => 700 + 1100 * Math.exp(-t / 0.3), 1.2, vent),
    sr,
    0,
    0.9,
  )
  const slide = (t: number) => ramp(t, 0.5, 0.72) * (1 - ramp(t, 1.6, 1.72))
  mix(
    out,
    tone(n, sr, (t) => 62 + 46 * slide(t), slide, SAW.slice(0, 16)),
    sr,
    0,
    0.3,
  )
  mix(out, air(n, sr, rng, 420, 1.2, slide), sr, 0, 0.7)
  mix(out, drive(boom(0.6, sr, 64, 50, 0.02, 0.11), 1.4), sr, 1.7, 1.2)
  mix(out, clunk(sr, rng, 240, 0.06, 1), sr, 1.7, 1)
  mix(out, clunk(sr, rng, 520, 0.03, 0.8), sr, 1.88, 0.6)
  return release(room(out, sr, 1.1, 3500, 0.4), sr, 0.35)
}

const computerThinking: Sfx1Recipe = (sr, rng, s) => {
  const out = buffer(s, sr)
  const scale = [1, 1.125, 1.25, 1.5, 1.667, 2, 2.25, 2.5, 3]
  const step = 0.076
  for (let k = 0; k * step < s - 0.12; k++) {
    if (k % 7 === 5) continue
    const f = 784 * scale[Math.floor(rng.next() * scale.length)]!
    const length = rng.next() < 0.25 ? 0.03 : 0.058
    const n = Math.round(length * sr)
    const gate = (t: number) => ramp(t, 0, 0.003) * (1 - ramp(t, length - 0.012, length))
    if (k % 3 === 0)
      mix(
        out,
        lowpass(
          square(n, sr, () => f, gate),
          sr,
          3500,
        ),
        sr,
        0.004 + k * step,
        0.35,
      )
    else
      mix(
        out,
        tone(n, sr, () => f, gate, [1, 0, 0.12]),
        sr,
        0.004 + k * step,
        0.6,
      )
  }
  const idle = (t: number) => 0.035 * (1 - ramp(t, s - 0.2, s))
  mix(
    out,
    tone(out.length, sr, () => 196, idle, DULL),
    sr,
  )
  return room(out, sr, 0.4, 5000, 0.2)
}

const hologram: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const out = buffer(s, sr)
  for (const ratio of [1, 1.5, 2.01, 3.02, 4.53]) {
    const beat = between(rng, 0.8, 2.2)
    const settle = (t: number) => 330 * ratio * (1 - 0.6 * Math.exp(-t / 0.13))
    const sway = (t: number) => 0.75 + 0.25 * Math.sin(TAU * beat * t)
    mix(out, tone(n, sr, settle, sway, [1, 0.25]), sr, 0, 0.5 / ratio ** 0.5)
  }
  // the picture jumps between levels until it locks
  const flicker = new Float64Array(n)
  let level = 0
  let left = 0
  for (let i = 0; i < n; i++) {
    if (left-- <= 0) {
      left = Math.round(between(rng, 0.012, 0.05) * sr)
      level = rng.next() < 0.45 ? 0.12 : 1
    }
    flicker[i] = i / sr < 0.62 ? level : 1
  }
  const light = lowpass(flicker, sr, 120)
  const scan = air(
    n,
    sr,
    rng,
    (t) => 3800 * 2 ** (0.8 * Math.sin(TAU * 1.7 * t)),
    3,
    () => 0.4,
  )
  for (let i = 0; i < n; i++)
    out[i] = light[i]! * (out[i]! * (0.7 + 0.3 * Math.sin((TAU * 58 * i) / sr)) + scan[i]!)
  shape(out, sr, (t) => ramp(t, 0, 0.12) * (1 - ramp(t, s - 0.7, s - 0.1)))
  return release(room(out, sr, 0.9, 6000, 0.35), sr, 0.2)
}

const robotServo: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const out = buffer(s, sr)
  for (const [from, to, top] of [
    [0.02, 0.46, 1],
    [0.6, 0.86, 1.32],
    [0.93, 1.08, 0.8],
  ] as const) {
    const turn = (t: number) => ramp(t, from, from + 0.09) * (1 - ramp(t, to - 0.07, to))
    const speed = (t: number) => top * (0.3 + 0.7 * turn(t))
    const on = (t: number) => ramp(t, from, from + 0.012) * (1 - ramp(t, to - 0.012, to))
    // the motor, then the gear teeth it drives, uneven once a turn of the wheel
    mix(
      out,
      tone(n, sr, (t) => 148 * speed(t), on, SAW.slice(0, 20)),
      sr,
      0,
      0.4,
    )
    const teeth = (t: number) => on(t) * (0.7 + 0.3 * Math.sin(TAU * 37 * t))
    mix(
      out,
      tone(n, sr, (t) => 962 * speed(t), teeth, [1, 0.5, 0.3, 0.2]),
      sr,
      0,
      0.42,
    )
    mix(
      out,
      air(n, sr, rng, (t) => 3400 * speed(t), 1.5, on),
      sr,
      0,
      0.2,
    )
    mix(out, clunk(sr, rng, 640, 0.01, 0.7), sr, to - 0.006, 0.45)
  }
  return out
}

const energyCharge: Sfx1Recipe = (sr, rng, s) => {
  const out = buffer(s, sr)
  const n = out.length
  const full = s - 0.16
  const hiss = svf(noise(n, rng), sr, 'band', (t) => 900 + 5200 * clamp01(t / full) ** 2, 1)
  let carrier = 0
  let modulator = 0
  let pulse = 0
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const u = clamp01(t / full)
    const f = 95 * 2 ** (3 * u ** 1.25)
    const level = (0.15 + 0.85 * u ** 1.4) * (1 - ramp(t, full, s - 0.01))
    const beat = 1 - (0.55 - 0.35 * u) * (0.5 + 0.5 * Math.cos(pulse))
    const core =
      Math.sin(carrier + (0.8 + 2.4 * u) * Math.sin(modulator)) + 0.4 * Math.sin(2 * carrier)
    out[i] = level * beat * (0.6 * core + 0.55 * u * hiss[i]!)
    carrier += (TAU * f) / sr
    modulator += (TAU * 1.503 * f) / sr
    pulse += (TAU * (4 + 30 * u * u)) / sr
  }
  for (let k = 0; k < 40; k++) {
    const at = full * rng.next() ** 0.5
    mix(out, burst(sr, rng, between(rng, 2500, 6500), 0.002, 1.5), sr, at, (0.8 * at) / full)
  }
  return out
}

const forceFieldLoop: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const raw = tone(
    n,
    sr,
    () => grid(100, s),
    () => 0.5,
    SAW,
  )
  mix(
    raw,
    tone(
      n,
      sr,
      () => grid(100.6, s),
      () => 0.5,
      SAW,
    ),
    sr,
  )
  mix(raw, noise(n, rng), sr, 0, 0.12)
  const sweep = (turns: number, f: number) => (t: number) =>
    f * 2 ** (0.9 * Math.sin((TAU * turns * t) / s))
  const out = around(raw, (x) => svf(x, sr, 'low', 420)).map((v) => 0.45 * v)
  mix(
    out,
    around(raw, (x) => svf(x, sr, 'band', sweep(2, 900), 5)),
    sr,
    0,
    1.1,
  )
  mix(
    out,
    around(raw, (x) => svf(x, sr, 'band', sweep(-3, 2300), 6)),
    sr,
    0,
    1.2,
  )
  for (let k = 0; k < 26; k++) {
    const at = s * rng.next()
    // a spark repeats with the mains' half waves while its arc lasts
    const strikes = 1 + Math.floor(rng.next() * 5)
    for (let j = 0; j < strikes; j++)
      mixRound(out, burst(sr, rng, between(rng, 2500, 6000), 0.0015, 1.2), sr, at + j * 0.01, 0.35)
  }
  return out
}

const radarPing: Sfx1Recipe = (sr, rng, s) => {
  const out = buffer(s, sr)
  const pitch = (t: number) => 1245 * (1 - 0.006 * ramp(t, 0, 0.3))
  const ping = tone(Math.round(1.6 * sr), sr, pitch, hit(0.003, 0.3), [1, 0.18, 0.06])
  mix(out, ping, sr)
  mix(out, lowpass(ping, sr, 1500), sr, 0.46, 0.3)
  mix(out, lowpass(lowpass(ping, sr, 1200), sr, 1200), sr, 0.92, 0.17)
  mix(out, burst(sr, rng, 1800, 0.004), sr, 0, 0.5)
  return release(room(out, sr, 4, 6000, 0.7), sr, 0.5)
}

const beamDown: Sfx1Recipe = (sr, rng, s) => {
  const out = buffer(s, sr)
  const n = out.length
  const land = 1.55
  // glints that sink and gather until the body stands there
  for (let k = 0; k < 150; k++) {
    const u = rng.next()
    const length = between(rng, 0.05, 0.16)
    const f = 5600 * 2 ** (-2.6 * u + between(rng, -0.55, 0.55))
    const glint = tone(Math.round(length * sr), sr, (t) => f * (1 - 0.5 * t), swell(length))
    const level = between(rng, 0.1, 0.32) * (0.4 + 0.6 * Math.sin(Math.PI * u ** 0.7))
    mix(out, glint, sr, u * (land - 0.12), level)
  }
  const column = (t: number) => ramp(t, 0, 0.5) * (1 - ramp(t, land - 0.15, land + 0.05))
  mix(
    out,
    air(n, sr, rng, (t) => 4200 * 2 ** ((-2.2 * t) / land), 2, column),
    sr,
    0,
    0.4,
  )
  const hum = (t: number) => column(t) * (0.7 + 0.3 * Math.sin(TAU * 11 * t))
  mix(
    out,
    tone(n, sr, (t) => 440 * 2 ** (-1.2 * clamp01(t / land)), hum, DULL),
    sr,
    0,
    0.14,
  )
  mix(out, boom(0.5, sr, 78, 50, 0.03, 0.09), sr, land, 0.8)
  mix(out, burst(sr, rng, 700, 0.03), sr, land, 0.5)
  return release(room(out, sr, 1.1, 6000, 0.45), sr, 0.4)
}

const dataStreamLoop: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const out = buffer(s, sr)
  const pitches = [880, 1175, 1318, 1760, 1976, 2349, 2637, 3520]
  const slots = Math.round(s * 24)
  for (let k = 0; k < slots; k++) {
    // packets of eight; about one slot in four stays empty
    if (rng.next() < 0.26 && k % 8 !== 0) continue
    const f = pitches[Math.floor(rng.next() * pitches.length)]!
    const blip = tone(Math.round(0.034 * sr), sr, () => f, swell(0.034, 0.5), [1, 0.3, 0.15])
    mixRound(out, blip, sr, (k * s) / slots, k % 8 === 0 ? 0.6 : between(rng, 0.15, 0.4))
  }
  // the carrier hops between two tones under the packets
  const bits = Array.from({ length: Math.round(s * 60) }, () => rng.next() < 0.5)
  const hop = (t: number) => (bits[Math.floor(t * 60) % bits.length] ? 600 : 480)
  mix(
    out,
    tone(n, sr, hop, () => 0.07, [1, 0.4, 0.25]),
    sr,
  )
  const scan = (t: number) => 3000 * 2 ** (0.7 * Math.sin((TAU * 4 * t) / s))
  mix(out, loopAir(n, sr, rng, 'band', scan, 1.5), sr, 0, 0.13)
  const pulse = (t: number) => 0.1 * (1 + 0.5 * Math.cos((TAU * 8 * t) / s))
  mix(
    out,
    tone(n, sr, () => grid(110, s), pulse, DULL),
    sr,
  )
  return around(out, (x) => room(x, sr, 0.6, 5000, 0.3))
}

// ── the list ───────────────────────────────────────────────────────────

const sound = (
  id: string,
  category: Sfx1Category,
  label: string,
  file: string,
  seconds: number,
  tags: string,
  recipe: Sfx1Recipe,
): Sfx1Module => ({
  info: {
    id,
    category,
    label,
    file: `${file}.wav`,
    seconds,
    loop: id.endsWith('-loop'),
    tags: tags.split(', '),
    author: 'Claude Opus 5.6 medium',
  },
  recipe,
})

// prettier-ignore
export const cinema: Sfx1Module[] = [
  sound('paper-swipe', 'transitions', 'Paper swipe', 'papswipe', 0.65, 'paper, sheet, slide, transition', paperSwipe),
  sound('film-burn', 'transitions', 'Film burn', 'filmburn', 2, 'projector, melt, vintage, cinema, crackle', filmBurn),
  sound('light-leak', 'transitions', 'Light leak', 'lightlk', 2.2, 'shimmer, glow, flare, dreamy, film', lightLeak),
  sound('tape-rewind', 'transitions', 'Tape rewind', 'rewind', 1.7, 'cassette, back, retro, video, flashback', tapeRewind),
  sound('tape-stop', 'transitions', 'Tape stop', 'tapestop', 1.3, 'slow down, cassette, power down, retro, stop', tapeStop),
  sound('fast-forward', 'transitions', 'Fast forward', 'fastfwd', 1.6, 'cassette, speed up, skip, retro, video', fastForward),
  sound('shutter-wipe', 'transitions', 'Shutter wipe', 'shutwipe', 0.7, 'blinds, slats, metal, close, transition', shutterWipe),
  sound('whip-pan', 'transitions', 'Whip pan', 'whippan', 0.38, 'camera, fast, cut, swipe, transition', whipPan),
  sound('zoom-in', 'transitions', 'Zoom in', 'zoomin', 0.8, 'closer, focus, sweep, rise, camera', zoomIn),
  sound('zoom-out', 'transitions', 'Zoom out', 'zoomout', 1, 'away, wide, sweep, fall, camera', zoomOut),
  sound('underwater-pass', 'transitions', 'Underwater pass', 'undwater', 2, 'water, dive, bubbles, muffled, sea', underwaterPass),
  sound('spin', 'transitions', 'Spin', 'spin', 1.3, 'rotate, turn, whirl, twirl, transition', spin),
  sound('slide-lock', 'transitions', 'Slide and lock', 'slidelck', 0.6, 'rail, latch, click, snap, mechanism', slideLock),
  sound('bass-drop', 'transitions', 'Bass drop', 'bassdrop', 2.8, 'sub, deep, fall, cinematic, dubstep', bassDrop),
  sound('braam', 'transitions', 'Braam', 'braam', 3.5, 'trailer, brass, horn, epic, cinematic', braam),
  sound('trailer-hit', 'transitions', 'Trailer hit', 'trailhit', 3.2, 'epic, impact, cinematic, drum, title', trailerHit),
  sound('sub-boom', 'transitions', 'Sub boom', 'subboom', 3, 'bass, deep, explosion, rumble, cinematic', subBoom),
  sound('metal-hit', 'transitions', 'Metal hit', 'metalhit', 2.8, 'steel, clang, industrial, impact, plate', metalHit),
  sound('ticking-tension-loop', 'ambience', 'Ticking tension', 'ticktens', 4, 'clock, countdown, suspense, thriller, loop', tickingTensionLoop),
  sound('heartbeat-build', 'transitions', 'Heartbeat build', 'heartbld', 3.4, 'heart, pulse, faster, suspense, fear', heartbeatBuild),
  sound('string-riser', 'transitions', 'String riser', 'strriser', 3.4, 'violins, tension, horror, glissando, build-up', stringRiser),
  sound('whoosh-hit', 'transitions', 'Whoosh and hit', 'whooshit', 2.1, 'impact, title, logo, reveal, cinematic', whooshHit),
  sound('silence-drop', 'transitions', 'Silence drop', 'siledrop', 2.7, 'reverse, suck, pause, stop, dramatic', silenceDrop),
  sound('drone-dark-loop', 'ambience', 'Dark drone', 'darkdron', 8, 'horror, scary, tension, cave, loop', droneDarkLoop),
  sound('spaceship-hum-loop', 'ambience', 'Spaceship hum', 'shiphum', 6, 'space, engine, sci-fi, cabin, loop', spaceshipHumLoop),
  sound('airlock-door', 'objects', 'Airlock door', 'airlock', 2.5, 'space, sci-fi, hiss, pressure, open', airlockDoor),
  sound('computer-thinking', 'interface', 'Computer thinking', 'compthnk', 2, 'beeps, processing, sci-fi, retro, robot', computerThinking),
  sound('hologram', 'interface', 'Hologram', 'hologram', 1.9, 'sci-fi, projection, flicker, appear, future', hologram),
  sound('robot-servo', 'objects', 'Robot servo', 'servo', 1.15, 'motor, arm, machine, sci-fi, mechanical', robotServo),
  sound('energy-charge', 'transitions', 'Energy charge', 'charge', 2.6, 'power up, sci-fi, weapon, build-up, electric', energyCharge),
  sound('force-field-loop', 'ambience', 'Force field', 'forcefld', 5, 'shield, electric, buzz, sci-fi, loop', forceFieldLoop),
  sound('radar-ping', 'interface', 'Radar ping', 'radar', 2.4, 'sonar, submarine, scan, search, echo', radarPing),
  sound('beam-down', 'transitions', 'Beam down', 'beamdown', 2.2, 'teleport, sci-fi, arrive, space, shimmer', beamDown),
  sound('data-stream-loop', 'ambience', 'Data stream', 'datastrm', 4, 'digital, network, computer, code, loop', dataStreamLoop),
]
