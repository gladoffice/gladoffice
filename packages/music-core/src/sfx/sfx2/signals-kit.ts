// SPDX-License-Identifier: Apache-2.0
/**
 * What the ringtones, alarms and public signals share (signals.ts, signals-public.ts): tuned
 * notes, beeps and beds over the takes of machines-kit.ts.
 */
import { hit, mix, partials, type Signal } from '../dsp'
import { type Curve, type Mode } from './kit'
import { between, unit, type Peak, type Take } from './machines-kit'

/** loops are cut here: the lead is over, so tails and room of the last round are in the start */
export const CUT = 2

/** a curve over the heard loop as a curve over the take */
export const heard =
  (c: Take, f: Curve): Curve =>
  (t) =>
    f((((t - CUT) % c.seconds) + c.seconds) % c.seconds)

/** plays `x` at `t` seconds of the heard sound */
export const play = (c: Take, out: Signal, x: Signal, t: number, gain = 1): Signal =>
  c.put(out, x, c.loop ? (t + CUT) % c.seconds : t, gain)

/** the frequency of a MIDI note */
export const hz = (note: number): number => 440 * 2 ** ((note - 69) / 12)

/**
 * A tuned struck part: its modes exactly at pitch (`Take.strike` spreads them, which a tune does
 * not bear), and the contact as a burst of `click` around `f`.
 */
export function chimed(c: Take, modes: Mode[], f = 2000, click = 0, attack = 0.001): Signal {
  const longest = Math.max(...modes.map((m) => m[2]))
  const out = c.part(1).shape(partials(6 * longest, c.sr, 1, modes), hit(attack, 1e6))
  return click ? mix(out, c.burst(f, 0.8, 0.0005, 0.003), c.sr, 0, click * 2) : out
}

/** a wooden bar over its tube: the overtone two octaves up dies at once */
export function marimba(c: Take, note: number, tau = 0.24): Signal {
  const f = hz(note)
  const modes: Mode[] = [
    [f, 1, tau],
    [4 * f, 0.22, tau * 0.22],
    [9.9 * f, 0.08, tau * 0.08],
  ]
  return chimed(c, modes, 1500, 0.1)
}

/** a metal bar over its tube, struck with felt */
export function vibes(c: Take, note: number, tau = 0.9): Signal {
  const f = hz(note)
  const modes: Mode[] = [
    [f, 1, tau],
    [f * 1.0012, 0.3, tau * 1.1],
    [4 * f, 0.13, tau * 0.25],
    [10 * f, 0.03, tau * 0.06],
  ]
  return chimed(c, modes, 1200, 0.03, 0.003)
}

/** a string plucked near its end */
export function pluck(c: Take, note: number, tau = 0.45): Signal {
  const f = hz(note)
  const modes = Array.from({ length: 14 }, (_, i): Mode => {
    const k = i + 1
    return [
      f * k * Math.sqrt(1 + 0.00025 * k * k),
      Math.abs(Math.sin(Math.PI * k * 0.19)) / k,
      tau / (1 + 0.28 * i),
    ]
  })
  return chimed(c, modes, 2600, 0.06)
}

/** only the end fades, over `soft` seconds: `between` would fade the first stroke as well */
export const dying =
  (seconds: number, soft: number): Curve =>
  (t) =>
    Math.min(1, (seconds - t) / soft)

/** a steady tone of `seconds` with soft ends */
export function beep(
  c: Take,
  freq: number | Curve,
  seconds: number,
  amps: number[] = [1],
  soft = 0.005,
): Signal {
  const p = c.part(seconds)
  return p.shape(p.tone(freq, amps), between(0, seconds, soft))
}

/** a tone struck by a circuit: it fades as `tau`, and is over after `seconds` */
export function ding(c: Take, f: number, seconds: number, tau: number, amps: number[]): Signal {
  const p = c.part(seconds)
  return p.shape(
    p.tone(f, amps),
    (t) => Math.min(1, t / 0.006, (seconds - t) / 0.05) * Math.exp(-t / tau),
  )
}

/** the small ceramic disc of household devices: thin, with a strong third harmonic */
export const PIEZO = [1, 0.08, 0.34, 0.05, 0.12]
/** a loudspeaker driven hard */
export const DRIVEN = [1, 0.35, 0.5, 0.2, 0.26, 0.12, 0.15, 0.08]

/** the horn of a public loudspeaker */
export const SPEAKER: Peak[] = [
  [950, 1.4, 1],
  [2300, 2, 0.7],
]

/** the quiet of a place under single signals: soft noise at `level` */
export function bed(c: Take, out: Signal, freq: number, level: number, q = 0.5): Signal {
  const quiet = unit(c.hiss('band', freq, q))
  if (!c.loop) c.shape(quiet, between(0, c.seconds, 0.08))
  return mix(out, quiet, c.sr, 0, level)
}

/** a telephone line passes 300 to 3400 Hz */
export const line = (c: Take, x: Signal): Signal => c.filter(c.filter(x, 'high', 300), 'low', 3300)
