// SPDX-License-Identifier: Apache-2.0
/**
 * A film editor's kit (docs/spec/sound-effects.md): whooshes by size and matter, risers and
 * downers, hits, sub drops, glitches, sounds for moving text, light and the camera. What
 * passes by follows the real geometry (`passBy`: 1/r in level, Doppler in pitch). A loop is
 * periodic by construction: its events wrap round the end and its filters run over two rounds.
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
import {
  DULL,
  SAW,
  TAU,
  air,
  around,
  between,
  boom,
  burst,
  clamp01,
  drift as drifted,
  drive,
  mixRound,
  ramp,
  release,
  room,
  type Curve,
} from './cinema-kit'
import { fork } from './ui-games-kit'

/** on between `from` and `to`, with edges of `edge` seconds */
const gate = (t: number, from: number, to: number, edge: number) =>
  ramp(t, from, from + edge) * (1 - ramp(t, to - edge, to))

/** a random control curve of unit RMS that moves at about `rate` Hz */
function drift(n: number, sr: number, rng: Random, rate: number): Curve {
  const x = drifted(n, sr, rng, rate)
  return (t) => x[Math.min(n - 1, Math.round(t * sr))]!
}

/** two small parts meeting: inharmonic modes over `f` and the noise of the contact */
function clack(sr: number, rng: Random, f: number, tau: number, contact: number): Signal {
  const out = partials(tau * 7, sr, f, [
    [1, 0.7, tau],
    [2.41, 0.5, tau * 0.65],
    [5.2, 0.3, tau * 0.4],
  ])
  return mix(out, burst(sr, rng, Math.min(5500, f * 6), Math.min(0.006, tau * 0.4)), sr, 0, contact)
}

/** something at `speed` m/s passes the ear at `miss` metres at the time `at` */
function passBy(at: number, speed: number, miss: number): { near: Curve; shift: Curve } {
  const distance = (t: number) => Math.hypot(speed * (t - at), miss)
  return {
    near: (t) => miss / distance(t),
    shift: (t) => 1 / (1 + (speed * speed * (t - at)) / distance(t) / 343),
  }
}

// ── whooshes ───────────────────────────────────────────────────────────

const whooshSmall: Sfx1Recipe = (sr, rng, s) => {
  // a pencil-sized thing: a narrow whistle of air, no weight
  const { near, shift } = passBy(0.13, 22, 0.5)
  const n = Math.round(s * sr)
  const edge = (t: number) => near(t) ** 1.6 * gate(t, 0, s, 0.06)
  const out = air(n, sr, rng, (t) => 1500 * shift(t) * (0.6 + 0.6 * near(t)), 3.2, edge)
  return mix(out, air(n, sr, rng, 3400, 1, edge), sr, 0, 0.22)
}

const whooshHuge: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const { near } = passBy(1.15, 26, 9)
  const churn = drift(n, sr, rng, 5)
  const front = (t: number) => near(t) ** 1.5 * (1 + 0.3 * churn(t)) * gate(t, -0.2, s, 0.4)
  const out = air(n, sr, rng, (t) => 60 + 85 * near(t), 0.9, front)
  const body = air(n, sr, rng, (t) => 170 + 330 * near(t) ** 2, 0.8, front)
  drive(mix(out, body, sr, 0, 0.75), 1.6)
  // the torn air closes behind it, late and bright
  const wake = (t: number) => ramp(t, 0.9, 1.5) * Math.exp(-Math.max(0, t - 1.5) / 0.42)
  const closing = air(n, sr, rng, (t) => 2600 - 520 * t, 0.7, wake)
  mix(out, closing, sr, 0, 0.3)
  return release(room(out, sr, 1.6, 2200, 0.35), sr, 0.6)
}

const whooshAiry: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const breath = swell(s, 0.85)
  const thin = svf(noise(n, rng), sr, 'high', 3600)
  const out = svf(thin, sr, 'band', (t) => 5200 + 3800 * breath(t), 0.7)
  shape(out, sr, (t) => breath(t) ** 1.4)
  const under = air(n, sr, rng, (t) => 1900 + 900 * breath(t), 0.8, breath)
  return mix(out, under, sr, 0, 0.16)
}

const whooshHeavy: Sfx1Recipe = (sr, rng, s) => {
  // a beam swung past: edges beat the air 21 times a second under a hoarse mid band
  const n = Math.round(s * sr)
  const { near, shift } = passBy(0.42, 15, 1.4)
  const rough = drift(n, sr, rng, 34)
  const beat = (t: number) => 0.62 + 0.38 * Math.sin(TAU * 21 * t)
  const swing = (t: number) => near(t) ** 1.9 * gate(t, 0, s, 0.18)
  const beaten = (t: number) => swing(t) * beat(t)
  const out = air(n, sr, rng, (t) => 210 + 420 * near(t), 1.1, beaten)
  mix(out, air(n, sr, rng, 115, 1, swing), sr)
  mix(
    out,
    tone(n, sr, (t) => 74 * shift(t), beaten, DULL),
    sr,
    0,
    0.35,
  )
  shape(out, sr, (t) => 2.4 * (1 + 0.35 * rough(t)))
  return drive(out, 1)
}

const whooshMetal: Sfx1Recipe = (sr, rng, s) => {
  // a long blade: the stream rings its bending modes, which pass with their Doppler shift
  const n = Math.round(s * sr)
  const { near, shift } = passBy(0.36, 30, 1.5)
  const cut = (t: number) => near(t) ** 1.3 * gate(t, 0, s, 0.12)
  const sing = (t: number) => cut(t) * ramp(t, 0.2, 0.45)
  const wind = noise(n, rng)
  const out = air(
    n,
    sr,
    rng,
    (t) => 4200 * shift(t),
    1.2,
    (t) => 0.35 * cut(t) ** 1.8,
  )
  for (const [ratio, level] of [
    [1, 0.7],
    [1.79, 0.9],
    [2.8, 0.8],
    [4.04, 0.6],
    [5.5, 0.4],
  ] as const) {
    const f = (t: number) => 860 * ratio * shift(t)
    mix(out, shape(svf(wind, sr, 'band', f, 55), sr, cut), sr, 0, 3 * level)
    mix(
      out,
      tone(n, sr, (t) => 1.004 * f(t), sing),
      sr,
      0,
      0.12 * level,
    )
  }
  return release(room(out, sr, 0.9, 7000, 0.3), sr, 0.25)
}

const whooshFire: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const flutter = drift(n, sr, rng, 15)
  const heat = swell(s, 0.6)
  const flare = (t: number) => heat(t) * Math.max(0.1, 1 + 0.5 * flutter(t))
  const out = svf(noise(n, rng), sr, 'low', (t) => 260 + 520 * heat(t))
  shape(out, sr, (t) => 1.5 * flare(t))
  const tongues = air(n, sr, rng, (t) => 900 + 900 * heat(t), 0.6, flare)
  drive(mix(out, tongues, sr, 0, 0.5), 1.5)
  for (let k = 0; k < 46; k++) {
    const pop = burst(sr, rng, between(rng, 1400, 6000), between(rng, 0.0008, 0.003), 1.3)
    mix(out, pop, sr, 0.2 + (s - 0.35) * rng.next(), between(rng, 0.2, 0.9))
  }
  return release(out, sr, 0.35)
}

/** a bubble rings at 3.26 m/s over its radius (Minnaert) and climbs as it rises */
function bubble(sr: number, rng: Random): Signal {
  const f = 3.26 / between(rng, 0.0016, 0.007)
  const tau = between(rng, 0.008, 0.03)
  return tone(Math.round(tau * 6 * sr), sr, (t) => f * (1 + 6 * t), hit(0.002, tau))
}

const whooshWater: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  // the drops keep their places at every sample rate: noise has a generator of its own
  const water = fork(rng)
  const lumps = drift(n, sr, water, 28)
  const surge = (t: number) => ramp(t, -0.04, 0.42) * Math.exp(-Math.max(0, t - 0.42) / 0.22)
  const wet = (t: number) => surge(t) * Math.abs(0.55 + 0.6 * lumps(t))
  const out = air(n, sr, water, (t) => 380 + 1000 * surge(t), 0.7, wet)
  // the crest breaks into drops: spray in grains, with bubbles under it
  for (let k = 0; k < 150; k++) {
    const at = 0.26 + 0.75 * rng.next() ** 1.5
    const drop = burst(sr, water, between(rng, 2200, 7000), between(rng, 0.001, 0.005), 1.6)
    mix(out, drop, sr, at, between(rng, 0.1, 0.45) * surge(at) ** 0.5)
  }
  for (let k = 0; k < 75; k++) {
    const at = 0.12 + (s - 0.3) * ((rng.next() + rng.next()) / 2)
    mix(out, bubble(sr, rng), sr, at, between(rng, 0.08, 0.32))
  }
  return release(out, sr, 0.3)
}

const whooshPaper: Sfx1Recipe = (sr, rng, s) => {
  // a sheet sails past and flaps, faster as it comes near
  const { near } = passBy(0.42, 7, 1)
  const out = air(Math.round(s * sr), sr, rng, 2300, 0.6, (t) => 0.22 * near(t) ** 2)
  for (let at = 0.01; at < s - 0.06; at += between(rng, 0.85, 1.15) / (15 + 21 * near(at))) {
    const level = near(at) ** 1.4 * between(rng, 0.7, 1)
    mix(out, burst(sr, rng, 2900, 0.009, 0.6), sr, at, level)
    mix(out, burst(sr, rng, between(rng, 520, 760), 0.012, 2), sr, at + 0.002, 1.1 * level)
  }
  return release(out, sr, 0.15)
}

const whooshElectric: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const { near, shift } = passBy(0.42, 24, 1.8)
  const jitter = drift(n, sr, rng, 60)
  const arc = (t: number) => near(t) * gate(t, 0, s, 0.12) * Math.max(0.15, 1 + 0.45 * jitter(t))
  const raw = tone(n, sr, (t) => 100 * shift(t) ** 2, arc, SAW)
  const out = mix(buffer(s, sr), raw, sr, 0, 0.35)
  mix(
    out,
    svf(raw, sr, 'band', (t) => 500 + 2900 * near(t) ** 1.5, 1.6),
    sr,
    0,
    2.4,
  )
  // sparks jump at the crests of the mains, two in every period
  for (let at = 0.01; at < s - 0.1; at += 0.01) {
    if (rng.next() > near(at) ** 0.7) continue
    mix(out, burst(sr, rng, between(rng, 3000, 8000), 0.0012, 1), sr, at, 1.5 * near(at))
  }
  return drive(out, 1.2)
}

const whooshDouble: Sfx1Recipe = (sr, rng, s) => {
  const n = Math.round(s * sr)
  const out = buffer(s, sr)
  for (const [at, f, level] of [
    [0.17, 1050, 0.8],
    [0.47, 1750, 1],
  ] as const) {
    const { near, shift } = passBy(at, 21, 0.9)
    const amp = (t: number) => near(t) ** 2.6 * gate(t, 0, s, 0.08)
    mix(
      out,
      air(n, sr, rng, (t) => f * shift(t) * (0.4 + near(t)), 1.1, amp),
      sr,
      0,
      level,
    )
    mix(out, air(n, sr, rng, f / 4, 1, amp), sr, 0, 0.5 * level)
  }
  return out
}

const whooshCircle: Sfx1Recipe = (sr, rng, s) => {
  // a rope's end at a steady two turns a second: the tone bends as it comes and goes
  const n = Math.round(s * sr)
  const turn = (t: number) => TAU * 2 * (t - 0.25)
  const near = (t: number) => 1 / (1.9 - Math.cos(turn(t))) - 0.2
  const doppler = (t: number) => 1 - 0.09 * Math.sin(turn(t))
  const amp = (t: number) => near(t) ** 1.2 * gate(t, 0, s, 0.22)
  const out = air(n, sr, rng, (t) => 760 * doppler(t) * (0.7 + 0.7 * near(t)), 2.6, amp)
  const closest = (t: number) => amp(t) ** 1.7
  const hiss = air(n, sr, rng, (t) => 2700 * doppler(t), 1, closest)
  const whir = tone(n, sr, (t) => 152 * doppler(t), amp, DULL)
  return mix(mix(out, hiss, sr, 0, 0.3), whir, sr, 0, 0.14)
}

const whooshReverse: Sfx1Recipe = (sr, rng, s) => {
  // a struck wash of air and its hall, turned round: it grows and stops dead
  const n = Math.round((s - 0.03) * sr)
  const strike = air(n, sr, rng, (t) => 380 + 5200 * Math.exp(-t / 0.3), 0.9, hit(0.001, 0.3))
  mix(strike, air(n, sr, rng, 260, 0.9, hit(0.001, 0.4)), sr, 0, 0.7)
  const back = release(room(strike, sr, 1.8, 6000, 0.8), sr, 0.12).reverse()
  return mix(buffer(s, sr), back, sr)
}

const flyBy: Sfx1Recipe = (sr, rng, s) => {
  // 65 m/s at 5 m: the pitch falls by nearly a fifth while it is overhead
  const n = Math.round(s * sr)
  const { near, shift } = passBy(1.05, 65, 5)
  const amp = (t: number) => near(t) * gate(t, 0, s, 0.25)
  const engine = tone(n, sr, (t) => 236 * shift(t), amp, SAW.slice(0, 26))
  mix(
    engine,
    tone(n, sr, (t) => 241.3 * shift(t), amp, SAW.slice(0, 26)),
    sr,
    0,
    0.8,
  )
  // distance dulls it: the air takes the highs first
  const out = svf(engine, sr, 'low', (t) => 700 + 4800 * near(t), 0.8)
  const closest = (t: number) => amp(t) ** 1.3
  const rush = air(n, sr, rng, (t) => 1500 * shift(t), 0.6, closest)
  mix(out, rush, sr, 0, 1.1)
  const wake = (t: number) => ramp(t, 1, 1.2) * Math.exp(-Math.max(0, t - 1.2) / 0.35)
  return release(mix(out, air(n, sr, rng, 320, 0.7, wake), sr, 0, 0.5), sr, 0.4)
}

// ── risers and downers ─────────────────────────────────────────────────

/** a riser stops at its summit, a moment before the file ends */
const SUMMIT = 0.05

const riserAir: Sfx1Recipe = (sr, rng, s) => {
  // no pitch: three narrow openings climb through one wind, and the wind widens
  const end = s - SUMMIT
  const u = (t: number) => clamp01(t / end)
  const wind = noise(Math.round(s * sr), rng)
  const out = buffer(s, sr)
  for (const [ratio, level] of [
    [1, 1],
    [1.6, 0.8],
    [2.7, 0.6],
  ] as const)
    mix(
      out,
      svf(wind, sr, 'band', (t) => 210 * ratio * 2 ** (4.3 * u(t)), 5),
      sr,
      0,
      level,
    )
  const open = svf(wind, sr, 'high', (t) => 9000 - 6000 * u(t))
  mix(
    out,
    shape(open, sr, (t) => 0.5 * u(t) ** 2.5),
    sr,
  )
  return shape(out, sr, (t) => (0.04 + 0.96 * u(t) ** 1.9) * gate(t, 0, end + 0.01, 0.01))
}

const riserSynth: Sfx1Recipe = (sr, rng, s) => {
  const end = s - SUMMIT
  const u = (t: number) => clamp01(t / end)
  const out = buffer(s, sr)
  for (let k = 0; k < 5; k++) {
    // five saws, apart at first and in tune at the top
    const apart = (k - 2) * 0.012
    const f = (k % 3 === 1 ? 196 : 98) * between(rng, 0.999, 1.001)
    const climb = (t: number) => f * 2 ** (2 * u(t) ** 1.3) * (1 + apart * (1 - 0.9 * u(t)))
    mix(
      out,
      tone(out.length, sr, climb, () => 0.35, SAW.slice(0, 40)),
      sr,
    )
  }
  const swept = svf(out, sr, 'low', (t) => 260 * 2 ** (5 * u(t)), 1.8)
  shape(swept, sr, (t) => (0.12 + 0.88 * u(t) ** 1.4) * gate(t, 0, end + 0.01, 0.01))
  return drive(swept, 0.8)
}

const riserMetal: Sfx1Recipe = (sr, rng, s) => {
  // bowed plates: inharmonic tones that beat faster and faster
  const end = s - SUMMIT
  const u = (t: number) => clamp01(t / end)
  const out = buffer(s, sr)
  const n = out.length
  for (const ratio of [1, 1.41, 1.93, 2.57, 3.19, 4.23, 5.6, 7.1]) {
    const phase = between(rng, 0, TAU)
    const first = between(rng, 2, 4)
    const beat = (t: number) => 0.55 + 0.45 * Math.sin(phase + TAU * t * (first + 5 * u(t) ** 2))
    const f = (t: number) => 415 * ratio * 2 ** (0.85 * u(t) ** 1.5)
    // the higher the mode, the later it speaks
    const speaks = (t: number) => beat(t) * (0.3 + 0.7 * u(t) ** (ratio / 3))
    const level = 0.4 / ratio ** 0.2
    mix(out, tone(n, sr, f, speaks), sr, 0, level)
    // the bow's own noise, where the ear is keenest
    if (ratio > 1.5 && ratio < 5) mix(out, air(n, sr, rng, f, 60, beat), sr, 0, 2 * level)
  }
  const grow = (t: number) => (0.06 + 0.94 * u(t) ** 1.7) * gate(t, 0, end + 0.012, 0.012)
  return shape(room(out, sr, 1.2, 8000, 0.4), sr, grow)
}

const riserPulse: Sfx1Recipe = (sr, rng, s) => {
  // beats that crowd together, 4 a second to 30, as in a snare build
  const end = s - SUMMIT
  const out = buffer(s, sr)
  for (let at = 0.004; at < end - 0.02; at += 1 / (4 * 7.5 ** (at / end))) {
    const u = at / end
    const f = 130 * 2 ** (1.6 * u)
    const beat = boom(0.2, sr, f, f, 0.008, 0.045 - 0.022 * u, [1, 0.6, 0.45, 0.3, 0.22, 0.15])
    mix(beat, burst(sr, rng, 1500 + 3000 * u, 0.012), sr, 0, 0.5 + 1.1 * u)
    mix(out, beat, sr, at, 0.22 + 0.78 * u ** 1.5)
  }
  const grow = (t: number) => clamp01(t / end) ** 3
  mix(
    out,
    air(out.length, sr, rng, (t) => 1200 + 4200 * grow(t), 0.9, grow),
    sr,
    0,
    0.3,
  )
  return shape(out, sr, (t) => 1 - ramp(t, end - 0.004, end + 0.012))
}

const downerSynth: Sfx1Recipe = (sr, rng, s) => {
  const out = buffer(s, sr)
  for (let k = 0; k < 5; k++) {
    const f = 760 * (1 + (k - 2) * 0.007) * between(rng, 0.999, 1.001)
    const fall = (t: number) => f * 2 ** ((-3.6 * t) / s)
    mix(out, tone(out.length, sr, fall, hit(0, 9), SAW.slice(0, 40)), sr, 0, 0.35)
  }
  const swept = svf(out, sr, 'low', (t) => 7000 * 2 ** ((-4.4 * t) / s), 1.6)
  shape(swept, sr, (t) => ramp(t, 0, 0.012) * (1 - 0.35 * (t / s)))
  return release(drive(swept, 0.9), sr, 0.4)
}

const downerPower: Sfx1Recipe = (sr, rng, s) => {
  // the current is cut: a relay falls, the rotor coasts and its hum sinks with it
  const n = Math.round(s * sr)
  const speed = (t: number) => (t < 0.1 ? 1 : Math.exp(-(t - 0.1) / 0.85))
  const level = (t: number) => ramp(t, 0, 0.02) * speed(t) ** 0.65
  const hum = [0.3, 0.45, 0.25, 0.3, 0.15, 0.17, 0.1, 0.1]
  const out = tone(n, sr, (t) => 120 * speed(t), level, hum)
  for (const [f, gain] of [
    [1480, 0.3],
    [2230, 0.2],
    [3710, 0.1],
  ] as const)
    mix(
      out,
      tone(n, sr, (t) => f * speed(t), level, [1, 0.3]),
      sr,
      0,
      gain,
    )
  const draught = air(n, sr, rng, (t) => 1900 * speed(t) + 120, 0.8, level)
  mix(out, draught, sr, 0, 0.55)
  mix(out, clack(sr, rng, 310, 0.022, 0.9), sr, 0.1, 1.5)
  return release(out, sr, 0.6)
}

const downerPulse: Sfx1Recipe = (sr, rng, s) => {
  // beats that fall apart and sink, each a little further away
  const out = buffer(s, sr)
  for (let at = 0.004; at < s - 0.3; at += 1 / (26 * 0.13 ** (at / s))) {
    const u = at / s
    const f = 620 * 2 ** (-2.8 * u)
    const beat = tone(Math.round(0.25 * sr), sr, () => f, hit(0.002, 0.018 + 0.05 * u), DULL)
    mix(beat, burst(sr, rng, 4200 * 2 ** (-3 * u), 0.008), sr, 0, 0.6)
    mix(out, beat, sr, at, 1 - 0.55 * u)
  }
  return release(room(out, sr, 1.1, 3500, 0.35), sr, 0.35)
}

// ── hits and sub drops ─────────────────────────────────────────────────

const hitSoft: Sfx1Recipe = (sr, rng, s) => {
  // a felt beater on a big skin: a contact of 8 ms leaves little above 500 Hz
  const n = Math.round(s * sr)
  const fall = (t: number) => 88 + 26 * Math.exp(-t / 0.05)
  const out = tone(n, sr, fall, hit(0.008, 0.17), [1, 0.4, 0.3])
  for (const [f, level, tau] of [
    [140, 0.45, 0.1],
    [236, 0.4, 0.075],
    // small speakers play only this
    [430, 0.7, 0.09],
  ] as const) {
    const mode = tone(n, sr, () => f, hit(0.008, tau))
    mix(out, mode, sr, 0, level)
  }
  mix(out, lowpass(burst(sr, rng, 380, 0.03), sr, 700), sr, 0.002, 1.1)
  return release(room(drive(out, 1), sr, 0.8, 1500, 0.35), sr, 0.35)
}

const hitHard: Sfx1Recipe = (sr, rng, s) => {
  const blow = boom(0.4, sr, 128, 210, 0.012, 0.05, [1, 0.6, 0.4, 0.3, 0.2, 0.15])
  mix(blow, burst(sr, rng, 1700, 0.016, 0.6), sr, 0, 2)
  mix(blow, burst(sr, rng, 5200, 0.005), sr, 0, 1.4)
  const out = mix(buffer(s, sr), drive(blow, 2.2), sr)
  // the room is held open for a fifth of a second and shut, as with a noise gate
  const held = (t: number) => ramp(t, 0.004, 0.012) * (1 - ramp(t, 0.2, 0.225))
  return mix(out, air(out.length, sr, rng, 900, 0.4, held), sr, 0, 0.55)
}

const hitCinematic: Sfx1Recipe = (sr, rng, s) => {
  // a fist on the lowest piano strings and a drum: stiff strings have sharp upper partials
  const out = buffer(s, sr)
  for (const [f, level] of [
    [32.7, 1],
    [34.65, 0.8],
    [38.9, 0.7],
    [49, 0.6],
  ] as const) {
    const string: [number, number, number][] = []
    for (let k = 1; k <= 34; k++) {
      const stiff = k * Math.sqrt(1 + 0.0004 * k * k)
      // the soundboard hardly radiates below 100 Hz
      const heard = Math.min(1, k / 5) ** 1.5 / k ** 0.6
      string.push([stiff, between(rng, 0.5, 1) * heard, 1.5 / (1 + 0.09 * k)])
    }
    mix(out, partials(s, sr, f, string), sr, between(rng, 0, 0.008), 0.6 * level)
  }
  mix(out, boom(1.4, sr, 58, 60, 0.03, 0.2), sr, 0, 1.1)
  mix(out, burst(sr, rng, 900, 0.03), sr, 0, 1.6)
  return release(room(drive(out, 0.8), sr, 2.4, 3500, 0.5), sr, 1)
}

const hitWood: Sfx1Recipe = (sr, rng, s) => {
  // a free bar bends in 1 : 2.76 : 5.4 : 8.93; the hollow under it answers at 190 Hz
  const bar = (f: number, tau: number) =>
    partials(0.4, sr, f, [
      [1, 1, tau],
      [2.76, 0.6, tau * 0.55],
      [5.4, 0.35, tau * 0.3],
      [8.93, 0.18, tau * 0.18],
    ])
  const out = mix(buffer(s, sr), bar(395, 0.042), sr)
  mix(
    out,
    tone(out.length, sr, () => 190, hit(0.002, 0.05), [1, 0.25]),
    sr,
    0,
    0.9,
  )
  mix(out, burst(sr, rng, 2100, 0.004), sr, 0, 1.3)
  // it bounces once on its rest
  mix(out, bar(412, 0.03), sr, 0.052, 0.28)
  return release(room(out, sr, 0.45, 3000, 0.35), sr, 0.2)
}

const hitGlass: Sfx1Recipe = (sr, rng, s) => {
  // a large bowl: rim modes near n², each split in two that beat, over a soft low blow
  const modes: [number, number, number][] = []
  for (const [ratio, level, tau] of [
    [1, 1, 0.75],
    [2.32, 0.8, 0.5],
    [4.25, 0.6, 0.32],
    [6.63, 0.4, 0.2],
    [9.38, 0.25, 0.12],
  ] as const)
    for (const split of [0.9985, 1.0015])
      modes.push([ratio * split * between(rng, 0.9995, 1.0005), level / 2, tau])
  const out = partials(s, sr, 640, modes)
  mix(out, burst(sr, rng, 5600, 0.004), sr, 0, 1.1)
  mix(out, boom(0.6, sr, 72, 60, 0.02, 0.12), sr, 0, 0.8)
  return release(room(out, sr, 1.6, 8000, 0.4), sr, 0.7)
}

const hitElectric: Sfx1Recipe = (sr, rng, s) => {
  // the arc strikes at every half wave of the mains, weaker each time, and lets go
  const out = boom(s, sr, 60, 340, 0.02, 0.13)
  for (let k = 0; k < 44; k++) {
    const level = Math.exp(-k / 15)
    if (k > 8 && rng.next() > level + 0.15) continue
    const strike = burst(sr, rng, between(rng, 2200, 5200), between(rng, 0.0012, 0.003), 0.6)
    mix(out, strike, sr, k * 0.01, 2.2 * level)
  }
  const buzz = tone(out.length, sr, () => 100, hit(0.002, 0.17), SAW)
  mix(
    out,
    svf(buzz, sr, 'band', (t) => 3200 * Math.exp(-t / 0.3) + 300, 1.2),
    sr,
    0,
    1.8,
  )
  return release(drive(out, 1.2), sr, 0.35)
}

const subDropShort: Sfx1Recipe = (sr, rng, s) => {
  const out = boom(s, sr, 41, 120, 0.075, 0.33, [1, 0.4, 0.35, 0.3, 0.3, 0.25, 0.2, 0.15])
  mix(out, burst(sr, rng, 1500, 0.004), sr, 0, 0.5)
  return release(drive(out, 1.9), sr, 0.35)
}

const subDropLong: Sfx1Recipe = (sr, _rng, s) => {
  // an even slide of almost two octaves at full level; overtones carry it on small speakers
  const fall = (t: number) => 104 * 2 ** (-1.9 * clamp01(t / (s - 0.4)))
  const level = (t: number) => ramp(t, 0, 0.05) * (0.8 + 0.2 * Math.sin(TAU * 7 * t))
  const overtones = [1, 0.5, 0.4, 0.26, 0.2, 0.14, 0.1, 0.07]
  return release(drive(tone(Math.round(s * sr), sr, fall, level, overtones), 1.5), sr, 0.8)
}

// ── glitches ───────────────────────────────────────────────────────────

/** holds every `hold`th sample and rounds it to `steps` levels, as a broken converter does */
function crush(x: Signal, hold: number, steps: number): Signal {
  let v = 0
  for (let i = 0; i < x.length; i++) {
    if (i % hold === 0) v = Math.round(x[i]! * steps) / steps
    x[i] = v
  }
  return x
}

const glitchShort: Sfx1Recipe = (sr, rng, s) => {
  const out = buffer(s, sr)
  const flat =
    (length: number): Curve =>
    (t) =>
      gate(t, 0, length, 0.0008)
  const chirp = (f: number, length: number) =>
    square(Math.round(length * sr), sr, () => f, flat(length))
  mix(out, chirp(1870, 0.016), sr, 0.002, 0.5)
  const dirt = shape(noise(Math.round(0.034 * sr), rng), sr, flat(0.034))
  mix(out, lowpass(crush(dirt, Math.round(sr / 5200), 3), sr, 7000), sr, 0.028, 0.8)
  mix(out, chirp(934, 0.011), sr, 0.072, 0.6)
  mix(out, chirp(110, 0.045), sr, 0.094, 0.8)
  return svf(out, sr, 'high', 120)
}

const glitchLong: Sfx1Recipe = (sr, rng, s) => {
  // a player that has lost its place: slices of one chord repeat, reversed or crushed
  const n = Math.round(s * sr)
  const chord = buffer(s, sr)
  for (const f of [146.8, 220, 277.2, 370])
    mix(
      chord,
      tone(
        n,
        sr,
        (t) => f * (1 + 0.5 * Math.floor(t * 3)),
        () => 0.3,
        SAW,
      ),
      sr,
    )
  const source = svf(chord, sr, 'band', (t) => 900 + 1500 * Math.sin(5 * t) ** 2, 0.7)
  // noise from its own generator: how much is drawn depends on the sample rate, the slices must not
  mix(source, noise(n, fork(rng)), sr, 0, 0.12)
  const out = buffer(s, sr)
  let at = 0.004
  while (at < s - 0.1) {
    const length = between(rng, 0.007, 0.075)
    const from = Math.floor(rng.next() * (n - length * sr - 1))
    const slice = source.slice(from, from + Math.round(length * sr))
    if (rng.next() < 0.3) slice.reverse()
    if (rng.next() < 0.45) crush(slice, Math.round(sr / between(rng, 2500, 9000)), 6)
    shape(slice, sr, (t) => gate(t, 0, length, 0.0012))
    const times = length < 0.025 ? 6 + Math.floor(rng.next() * 9) : 1 + Math.floor(rng.next() * 3)
    const level = between(rng, 0.6, 1.1)
    for (let k = 0; k < times && at < s - 0.08; k++, at += length) mix(out, slice, sr, at, level)
    if (rng.next() < 0.35) at += between(rng, 0.02, 0.09)
  }
  return lowpass(out, sr, 9000)
}

const glitchData: Sfx1Recipe = (sr, rng, s) => {
  // packets in two tones, 1200 and 2200 Hz at 1200 baud, and one that arrives broken
  const out = buffer(s, sr)
  for (const [from, length, broken] of [
    [0.004, 0.16, false],
    [0.2, 0.07, false],
    [0.3, 0.2, true],
    [0.54, 0.05, false],
    [0.62, 0.05, false],
    [0.7, 0.24, false],
  ] as const) {
    const bits = Array.from({ length: Math.ceil(length * 1200) + 1 }, () => rng.next() < 0.5)
    const f = (t: number) => (bits[Math.floor(t * 1200)] ? 1200 : 2200) * (broken ? 0.37 : 1)
    const n = Math.round(length * sr)
    const packet = tone(n, sr, f, () => 1, [1, 0.15, 0.2])
    if (broken) {
      crush(mix(packet, noise(n, rng), sr, 0, 0.5), Math.round(sr / 4000), 2)
      shape(packet, sr, (t) => 0.2 + 0.8 * ramp(Math.sin(TAU * 31 * t), -0.5, -0.1))
    }
    shape(packet, sr, (t) => gate(t, 0, length, 0.002))
    mix(out, packet, sr, from, broken ? 0.7 : 0.8)
  }
  return lowpass(out, sr, 8000)
}

const glitchVideo: Sfx1Recipe = (sr, rng, s) => {
  // lost tracking: the heads cross the wrong track 50 times a second, in rolling bands of
  // noise, while the sound on the edge of the tape wavers and drops out
  const n = Math.round(s * sr)
  const wow = drift(n, sr, rng, 7)
  const roll = (t: number) =>
    Math.max(0, Math.sin(TAU * 2.6 * t + 0.6)) ** 0.7 * gate(t, 0, s, 0.05)
  const head = (t: number) => Math.exp(-((t * 50) % 1) / 0.22)
  const snow = svf(noise(n, rng), sr, 'high', 1500)
  const out = lowpass(
    shape(snow, sr, (t) => roll(t) * (0.15 + head(t))),
    sr,
    8500,
  )
  const buzz = tone(
    n,
    sr,
    () => 50,
    (t) => 0.2 + roll(t),
    SAW,
  )
  mix(out, svf(buzz, sr, 'high', 250), sr, 0, 0.7)
  drive(out, 1.6)
  const heard = (t: number) => (1 - 0.95 * roll(t)) * gate(t, 0, s, 0.03)
  for (const f of [330, 415, 494])
    mix(
      out,
      tone(n, sr, (t) => f * (1 + 0.035 * wow(t)), heard, DULL),
      sr,
      0,
      0.16,
    )
  return out
}

// ── text ───────────────────────────────────────────────────────────────

const textTyping: Sfx1Recipe = (sr, rng, s) => {
  // letters that appear by themselves: small and even, with a breath between words
  const out = buffer(s, sr)
  let at = 0.004
  for (const letters of [5, 3, 7, 4, 6]) {
    for (let k = 0; k < letters && at < s - 0.05; k++, at += 0.058) {
      const tick = partials(0.05, sr, between(rng, 1750, 2050), [
        [1, 0.7, 0.006],
        [2.3, 0.25, 0.003],
      ])
      mix(tick, burst(sr, rng, 3800, 0.0016), sr, 0, 0.6)
      mix(out, tick, sr, at, k === 0 ? 1 : between(rng, 0.65, 0.85))
    }
    at += 0.062
  }
  return out
}

const letterPops: Sfx1Recipe = (sr, rng, s) => {
  // nine letters jump out one after another, up a pentatonic scale
  const out = buffer(s, sr)
  for (const [k, step] of [0, 2, 4, 7, 9, 12, 14, 16, 19].entries()) {
    const f = 330 * 2 ** (step / 12)
    const jump = (t: number) => f * (1 + 0.9 * clamp01(t / 0.045))
    const pop = tone(Math.round(0.14 * sr), sr, jump, hit(0.003, 0.022), [1, 0.18, 0.06])
    mix(pop, burst(sr, rng, 2600, 0.0015), sr, 0, 0.35)
    mix(out, pop, sr, 0.004 + k * 0.115 + between(rng, 0, 0.008), 0.75 + 0.03 * k)
  }
  return out
}

const underlineSwipe: Sfx1Recipe = (sr, rng, s) => {
  // a felt tip drawn under a word: rough drag, a squeak of stick and slip, the lift
  const n = Math.round(s * sr)
  const end = s - 0.1
  const speed = (t: number) => gate(t, 0.012, end, 0.09)
  const grain = drift(n, sr, rng, 190)
  const drag = (t: number) => speed(t) * (0.4 + 0.6 * Math.abs(grain(t)))
  const out = air(n, sr, rng, (t) => 1500 + 1700 * clamp01(t / end), 0.9, drag)
  const slip = (t: number) => speed(t) ** 3 * (0.3 + 0.7 * Math.abs(grain(t)))
  const squeak = (t: number) => 1240 * (1 + 0.28 * clamp01(t / end) + 0.012 * grain(t))
  mix(out, tone(n, sr, squeak, slip, [1, 0.5, 0.35, 0.15]), sr, 0, 0.2)
  mix(out, clack(sr, rng, 420, 0.01, 0.8), sr, 0.002, 0.45)
  return mix(out, clack(sr, rng, 760, 0.006, 0.8), sr, end + 0.012, 0.35)
}

const counterTickLoop: Sfx1Recipe = (sr, rng, s) => {
  // a counter that runs: twenty dry electronic ticks a second, every tenth marked
  const out = buffer(s, sr)
  for (let k = 0; k < s * 20; k++) {
    const marked = k % 10 === 0
    const f = marked ? 1568 : k % 2 ? 1175 : 1320
    const n = Math.round(0.03 * sr)
    const tick = tone(n, sr, () => f, hit(0.0006, 0.0045), [1, 0.4, 0.25, 0.12])
    mix(tick, burst(sr, rng, 5200, 0.001), sr, 0, 0.4)
    mixRound(out, tick, sr, 0.02 + k / 20, marked ? 1 : 0.68)
  }
  return around(out, (x) => room(x, sr, 0.25, 6000, 0.25))
}

const numberRollLoop: Sfx1Recipe = (sr, rng, s) => {
  // number wheels: the ratchet teeth of three at 16, 10 and 6 a second, in a thin case
  const out = buffer(s, sr)
  for (const [rate, f, level] of [
    [16, 1050, 0.8],
    [10, 780, 0.85],
    [6, 560, 0.9],
  ] as const)
    for (let k = 0; k < rate * s; k++) {
      const at = (k + 0.3 + between(rng, -0.06, 0.06)) / rate
      const tooth = clack(sr, rng, f * between(rng, 0.96, 1.04), 0.011, 0.9)
      mixRound(out, tooth, sr, at, level * between(rng, 0.75, 1))
      mixRound(out, burst(sr, rng, 2600, 0.002), sr, at + 0.014, 0.3 * level)
    }
  const rub = around(noise(out.length, rng), (x) => svf(x, sr, 'band', 1300, 0.8))
  mix(
    out,
    shape(rub, sr, (t) => 0.6 + 0.4 * Math.sin(TAU * 16 * t)),
    sr,
    0,
    0.16,
  )
  return around(out, (x) => svf(room(x, sr, 0.18, 4000, 0.4), sr, 'high', 160))
}

// ── light and camera ───────────────────────────────────────────────────

const cameraFlash: Sfx1Recipe = (sr, rng, s) => {
  // the tube fires in a thousandth of a second; then its capacitor charges, whining upwards
  const n = Math.round(s * sr)
  const out = buffer(s, sr)
  mix(out, burst(sr, rng, 3000, 0.0035, 0.4), sr, 0, 2.4)
  mix(out, boom(0.2, sr, 170, 260, 0.006, 0.022), sr)
  mix(out, burst(sr, rng, 900, 0.03, 0.6), sr, 0.002, 0.7)
  drive(out, 1.3)
  const charge = (t: number) => 1 - Math.exp(-Math.max(0, t - 0.1) / 0.55)
  const whine = (t: number) => ramp(t, 0.09, 0.3) * (1 - ramp(t, s - 0.45, s - 0.02))
  const pitch = (t: number) => 950 + 2700 * charge(t)
  return mix(out, tone(n, sr, pitch, whine, [0.37, 1, 0, 0.25]), sr, 0, 0.12)
}

const lightFlicker: Sfx1Recipe = (sr, rng, s) => {
  // a fluorescent tube that will not start: the glass pings and the choke hums while it is lit
  const n = Math.round(s * sr)
  const out = buffer(s, sr)
  const lit = [
    [0.005, 0.05],
    [0.16, 0.24],
    [0.36, 0.4],
    [0.47, 0.72],
    [0.95, 0.99],
    [1.05, 1.1],
    [1.2, s],
  ] as const
  const on = (t: number) => lit.reduce((v, [from, to]) => v + gate(t, from, to, 0.004), 0)
  const hum = tone(
    n,
    sr,
    () => 100,
    (t) => 0.12 + on(t),
    SAW,
  )
  mix(out, svf(hum, sr, 'band', 1300, 0.8), sr, 0, 0.8)
  mix(out, svf(hum, sr, 'low', 330), sr, 0, 0.3)
  for (const [from] of lit) {
    const ping = partials(0.3, sr, between(rng, 1850, 2000), [
      [1, 0.4, 0.045],
      [2.71, 0.3, 0.03],
      [4.9, 0.15, 0.015],
    ])
    mix(ping, burst(sr, rng, 4500, 0.002), sr)
    mix(out, ping, sr, from, between(rng, 0.7, 1))
  }
  return release(out, sr, 0.35)
}

const focusPull: Sfx1Recipe = (sr, rng, s) => {
  // the lens motor runs past the point, comes back a little, and settles with a tick
  const n = Math.round(s * sr)
  const out = buffer(s, sr)
  for (const [from, to, f] of [
    [0.004, 0.44, 1],
    [0.5, 0.66, 0.78],
    [0.7, 0.77, 0.9],
  ] as const) {
    const turn = (t: number) => gate(t, from, to, 0.035)
    const speed = (t: number) => f * (0.55 + 0.45 * turn(t))
    const teeth = (t: number) => turn(t) * (0.75 + 0.25 * Math.sin(TAU * 62 * t))
    const gear = tone(n, sr, (t) => 1730 * speed(t), teeth, [1, 0.12, 0.3])
    const rotor = tone(n, sr, (t) => 433 * speed(t), turn, [1, 0.5, 0.2])
    const rub = air(n, sr, rng, (t) => 3100 * speed(t), 1.4, teeth)
    mix(out, gear, sr, 0, 0.22)
    mix(out, rotor, sr, 0, 0.2)
    mix(out, rub, sr, 0, 0.45)
  }
  return mix(out, clack(sr, rng, 1250, 0.007, 0.9), sr, 0.8, 0.8)
}

const projectorLoop: Sfx1Recipe = (sr, rng, s) => {
  // 24 pictures a second: the claw pulls, the film slaps into the gate, over motor and fan
  const out = buffer(s, sr)
  for (let k = 0; k < s * 24; k++) {
    const at = (k + 0.2) / 24
    mixRound(out, clack(sr, rng, between(rng, 590, 630), 0.008, 1), sr, at, between(rng, 1.6, 2))
    mixRound(out, burst(sr, rng, 2300, 0.005), sr, at + 0.017, between(rng, 0.35, 0.5))
    mixRound(out, burst(sr, rng, 240, 0.009, 1.5), sr, at + 0.003, 0.9)
  }
  mix(
    out,
    tone(
      out.length,
      sr,
      () => 100,
      () => 0.09,
      [0.6, 1, 0.3, 0.4, 0.15, 0.2],
    ),
    sr,
  )
  const fan = around(noise(out.length, rng), (x) => svf(x, sr, 'band', 620, 0.5))
  mix(out, fan, sr, 0, 0.22)
  return around(out, (x) => room(x, sr, 0.3, 3000, 0.35))
}

const shutterBurst: Sfx1Recipe = (sr, rng, s) => {
  // eight pictures a second: mirror up, first curtain, second curtain, mirror down
  const out = buffer(s, sr)
  for (let at = 0.004; at < s - 0.09; at += 0.125 + between(rng, 0, 0.002)) {
    mix(out, clack(sr, rng, 430, 0.011, 0.9), sr, at, 0.8)
    mix(out, burst(sr, rng, 4300, 0.0025), sr, at + 0.027, 1.2)
    mix(out, burst(sr, rng, 3500, 0.003), sr, at + 0.036, 1.1)
    mix(out, clack(sr, rng, 350, 0.014, 1), sr, at + 0.058)
    // the motor sets the shutter again
    mix(out, air(Math.round(0.05 * sr), sr, rng, 1900, 2, swell(0.05)), sr, at + 0.066, 0.25)
  }
  return room(out, sr, 0.2, 5000, 0.25)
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

/** one riser in its three lengths */
const risers = (id: string, label: string, file: string, tags: string, recipe: Sfx1Recipe) =>
  (['short', 'medium', 'long'] as const).map((length, k) =>
    sound(
      `riser-${id}-${length}`,
      'transitions',
      `${label} riser, ${k + 1} s`,
      `${file}${length[0]}`,
      k + 1,
      `${tags}, ${length}`,
      recipe,
    ),
  )

// prettier-ignore
export const editKit: Sfx1Module[] = [
  sound('whoosh-small', 'transitions', 'Small whoosh', 'whsmall', 0.32, 'light, thin, throw, caption, transition', whooshSmall),
  sound('whoosh-huge', 'transitions', 'Huge whoosh', 'whhuge', 2.8, 'giant, massive, planet, epic, pass by', whooshHuge),
  sound('whoosh-airy', 'transitions', 'Airy whoosh', 'whairy', 1.1, 'soft, breath, gentle, veil, transition', whooshAiry),
  sound('whoosh-heavy', 'transitions', 'Heavy whoosh', 'whheavy', 0.95, 'swing, club, weight, fight, low', whooshHeavy),
  sound('whoosh-metal', 'transitions', 'Metallic whoosh', 'whmetal', 1.1, 'blade, sword, steel, ring, logo', whooshMetal),
  sound('whoosh-fire', 'transitions', 'Fire whoosh', 'whfire', 1.5, 'flame, fireball, burn, ignite, torch', whooshFire),
  sound('whoosh-water', 'transitions', 'Water whoosh', 'whwater', 1.4, 'splash, wave, liquid, spray, transition', whooshWater),
  sound('whoosh-paper', 'transitions', 'Paper whoosh', 'whpaper', 0.95, 'sheet, flutter, flap, fly, collage', whooshPaper),
  sound('whoosh-electric', 'transitions', 'Electric whoosh', 'whelec', 1, 'spark, buzz, energy, power, tech', whooshElectric),
  sound('whoosh-double', 'transitions', 'Double whoosh', 'whdouble', 0.75, 'twice, two, in and out, swing, transition', whooshDouble),
  sound('whoosh-circle', 'transitions', 'Circling whoosh', 'whcircle', 2, 'lasso, round, orbit, turn, rope', whooshCircle),
  sound('whoosh-reverse', 'transitions', 'Reverse whoosh', 'whrevers', 1.2, 'backwards, suck, pull, cut, build-up', whooshReverse),
  sound('fly-by', 'transitions', 'Fly-by', 'flyby', 2.3, 'doppler, pass, plane, speed, race', flyBy),
  ...risers('air', 'Air', 'riair', 'build-up, wind, noise, tension, sweep', riserAir),
  ...risers('synth', 'Synth', 'risyn', 'build-up, electronic, dance, tension, sweep', riserSynth),
  ...risers('metal', 'Metallic', 'rimet', 'build-up, horror, eerie, tension, bowed', riserMetal),
  ...risers('pulse', 'Pulse', 'ripul', 'build-up, beat, accelerate, tension, countdown', riserPulse),
  sound('downer-synth', 'transitions', 'Synth downer', 'dnsynth', 1.6, 'fall, down, electronic, release, sweep', downerSynth),
  sound('downer-power', 'transitions', 'Machine winding down', 'dnpower', 2.8, 'shut down, blackout, turn off, machine, fail', downerPower),
  sound('downer-pulse', 'transitions', 'Pulse downer', 'dnpulse', 2.2, 'slow down, beat, fall, fade, end', downerPulse),
  sound('hit-soft', 'transitions', 'Soft hit', 'hitsoft', 1, 'gentle, thump, title, drum, muffled', hitSoft),
  sound('hit-hard', 'transitions', 'Hard hit', 'hithard', 0.45, 'punch, smack, snap, action, cut', hitHard),
  sound('hit-cinematic', 'transitions', 'Cinematic hit', 'hitcine', 3.3, 'dark, piano, reveal, drama, trailer', hitCinematic),
  sound('hit-wood', 'transitions', 'Wooden hit', 'hitwood', 0.5, 'knock, block, plank, natural, accent', hitWood),
  sound('hit-glass', 'transitions', 'Glassy hit', 'hitglass', 2.2, 'crystal, bright, ring, logo, elegant', hitGlass),
  sound('hit-electric', 'transitions', 'Electric hit', 'hitelec', 1, 'shock, zap, spark, short circuit, energy', hitElectric),
  sound('sub-drop-short', 'transitions', 'Short sub drop', 'subshort', 1.1, 'bass, kick, deep, low, beat', subDropShort),
  sound('sub-drop-long', 'transitions', 'Long sub drop', 'sublong', 3.2, 'bass, slide, deep, low, slow motion', subDropLong),
  sound('glitch-short', 'transitions', 'Short glitch', 'glshort', 0.15, 'digital, blip, error, cut, tech', glitchShort),
  sound('glitch-long', 'transitions', 'Long glitch', 'gllong', 1.8, 'digital, stutter, broken, skip, tech', glitchLong),
  sound('glitch-data', 'transitions', 'Data glitch', 'gldata', 0.96, 'modem, computer, signal, hacker, transfer', glitchData),
  sound('glitch-video', 'transitions', 'Video tape glitch', 'glvideo', 1.2, 'vhs, tracking, retro, static, television', glitchVideo),
  sound('text-typing', 'interface', 'Text typing on', 'texttype', 1.8, 'letters, title, subtitle, caption, ticks', textTyping),
  sound('letter-pops', 'interface', 'Letter pops', 'letpops', 1.15, 'text, title, bounce, playful, appear', letterPops),
  sound('underline-swipe', 'interface', 'Underline', 'underlin', 0.55, 'marker, highlight, pen, draw, line', underlineSwipe),
  sound('counter-tick-loop', 'interface', 'Counter ticking', 'counter', 4, 'numbers, count up, statistics, score, loop', counterTickLoop),
  sound('number-roll-loop', 'interface', 'Number roll', 'numroll', 4, 'wheels, odometer, mechanical, jackpot, loop', numberRollLoop),
  sound('camera-flash', 'objects', 'Camera flash', 'camflash', 1.6, 'photo, paparazzi, strobe, light, recharge', cameraFlash),
  sound('light-flicker', 'home', 'Light flicker', 'flicker', 2, 'fluorescent, neon, tube, lamp, horror', lightFlicker),
  sound('focus-pull', 'objects', 'Focus pull', 'focuspul', 0.86, 'autofocus, lens, camera, motor, blur', focusPull),
  sound('projector-loop', 'machines', 'Film projector', 'projectr', 5, 'cinema, reel, vintage, movie, loop', projectorLoop),
  sound('shutter-burst', 'objects', 'Shutter burst', 'shutburs', 1.1, 'camera, photos, paparazzi, continuous, sport', shutterBurst),
]
