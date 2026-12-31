// SPDX-License-Identifier: Apache-2.0
/**
 * The players of the instrument sounds: a plucked or struck string is a list of dying
 * harmonics with the knock of its finger, pick or hammer; a wind or a bow is one tone that is
 * never cut between slurred notes, whose upper harmonics come and go with its strength.
 */
import { CLASSIC_KEYS } from '../../synth/instruments'
import { SYNTHS } from '../../synth/instruments/synths'
import type { Voice } from '../../synth/instruments/voice'
import { hash32, mulberry32, type Random } from '../../synth/prng'
import { buffer, hit, mix, noise, partials, shape, svf, tone, type Signal } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { STRINGS, WINDS, type Row } from './instruments-spectra'
import { hiss, midi, sound, unit, type Bands, type Modes, type Room } from './percussion-kit'

export interface Band extends Room {
  /** timing, tuning and vibrato: apart from the noise, whose length depends on the rate */
  events: Random
}
export type StringName = keyof typeof STRINGS
export type WindName = keyof typeof WINDS
type Curve = (t: number) => number

/** a random share of ± `spread` */
export const stray = (c: Band, spread: number) => spread * (2 * c.events.next() - 1)

/** the rows around a pitch and how far it is from the first to the second */
function around(rows: Row[], note: number): [Row, Row, number] {
  const i = rows.findIndex((row) => row[0] >= note)
  if (i === 0) return [rows[0]!, rows[0]!, 0]
  if (i < 0) return [rows.at(-1)!, rows.at(-1)!, 0]
  const [a, b] = [rows[i - 1]!, rows[i]!]
  return [a, b, (note - a[0]) / (b[0] - a[0])]
}
const levels = (row: Row) => row[1].split(' ').map(Number)
const gain = (db: number) => 10 ** (db / 20)

// ── strings ───────────────────────────────────────────────────────────

interface Touch {
  /** what is heard of the finger, the pick or the hammer */
  knock: Bands
  /** a second string of the same note, this much higher (a share) */
  split?: number
  /** a stiff string's partials lie higher: k √(1 + stiff k²) */
  stiff?: number
  /** the string clanks on the frets: harmonics above the measured ones up to 3 kHz, dB, dB a second */
  clank?: [level: number, fall: number]
}
const TOUCH: Record<StringName, Touch> = {
  guitar: {
    knock: [105, 4, 0.09, 0.002, 0.05, 210, 4, 0.06, 0.001, 0.03, 3200, 0.7, 0.05, 0.0005, 0.005],
  },
  clean: { knock: [2600, 0.8, 0.03, 0.0005, 0.004] },
  slap: {
    knock: [900, 0.8, 0.22, 0.0005, 0.008, 3400, 0.7, 0.5, 0.0004, 0.005],
    clank: [-35, 90],
  },
  finger: { knock: [700, 0.8, 0.05, 0.001, 0.008] },
  banjo: { knock: [330, 2, 0.16, 0.001, 0.02, 3000, 0.7, 0.08, 0.0004, 0.004] },
  ukulele: { knock: [220, 3, 0.12, 0.001, 0.03, 2200, 0.7, 0.05, 0.0006, 0.006] },
  mandolin: { knock: [420, 2, 0.08, 0.001, 0.02, 4200, 0.7, 0.07, 0.0004, 0.004], split: 0.0016 },
  koto: { knock: [260, 2, 0.08, 0.001, 0.02, 3600, 0.8, 0.07, 0.0004, 0.005] },
  guzheng: { knock: [240, 2, 0.06, 0.001, 0.02, 4200, 0.8, 0.06, 0.0004, 0.005], split: 0.0006 },
  pipa: { knock: [500, 2, 0.12, 0.0008, 0.015, 3800, 0.8, 0.1, 0.0004, 0.005] },
  oud: { knock: [125, 3, 0.12, 0.001, 0.04, 1900, 0.7, 0.05, 0.0006, 0.006], split: 0.001 },
  shamisen: { knock: [340, 2, 0.4, 0.0008, 0.022, 2600, 0.7, 0.3, 0.0004, 0.007] },
  kora: { knock: [190, 2.5, 0.12, 0.001, 0.03, 1500, 0.8, 0.04, 0.0006, 0.007] },
  piano: {
    knock: [90, 1.5, 0.1, 0.002, 0.04, 700, 0.8, 0.07, 0.001, 0.014],
    split: 0.0004,
    stiff: 0.00022,
  },
  harpsi: { knock: [2600, 0.7, 0.07, 0.0004, 0.005], split: 0.0003 },
  pizz: { knock: [450, 1.5, 0.1, 0.001, 0.014, 2000, 0.7, 0.04, 0.0006, 0.005] },
  dbpizz: { knock: [110, 1.5, 0.14, 0.002, 0.03, 1100, 0.7, 0.15, 0.001, 0.008] },
  sitar: { knock: [2800, 0.8, 0.06, 0.0005, 0.005] },
}

export interface Pluck {
  /** dB an octave above 500 Hz: a harder stroke is a brighter one */
  hard?: number
  /** the string is stopped after so many seconds */
  stop?: number
  /** semitones the string is pulled, or the slide moves */
  bend?: Curve
}

/** one note of a string, its peak at 1; ends once it is too faint to hear */
export function pluck(
  c: Band,
  name: StringName,
  note: number,
  seconds: number,
  { hard = 0, stop = Infinity, bend }: Pluck = {},
): Signal {
  const touch = TOUCH[name]
  const [low, high, share] = around(STRINGS[name] as Row[], note)
  const [a, b] = [levels(low), levels(high)]
  const at = (i: 2 | 3 | 4) => low[i]! + share * (high[i]! - low[i]!)
  const hz = midi(note + stray(c, 0.015))
  const length = Math.min(seconds, stop + 0.15)
  const modes: Modes = []
  for (let k = 1; k <= Math.max(a.length, b.length); k++) {
    const khz = (k * hz) / 1000
    const level = (a[k - 1] ?? -56) * (1 - share) + (b[k - 1] ?? -56) * share
    const db = level + hard * Math.max(0, Math.log2(khz / 0.5))
    if (db < -52) continue
    const fast = Math.min(260, at(2) + at(3) * khz)
    const slow = Math.min(fast, at(4) + 0.3 * at(3) * khz)
    // the aftersound takes over about a third of a second in
    const rest = fast - slow > 2 ? gain(-0.35 * (fast - slow)) : 1
    const ratio = k * Math.sqrt(1 + (touch.stiff ?? 0) * k * k)
    modes.push(ratio, gain(db) * rest, 8.686 / slow)
    if (rest < 1) modes.push(ratio, gain(db) * (1 - rest), 8.686 / fast)
  }
  if (touch.clank)
    for (let k = Math.max(a.length, b.length) + 1; k * hz < 3000; k++) {
      // no two neighbours alike, as where the string touches a fret leaves gaps
      const db = touch.clank[0] - 3 * ((k * 3) % 4)
      modes.push(k, gain(db), 8.686 / touch.clank[1])
    }
  const out = strike(c, length, hz, modes, bend)
  if (touch.split) mix(out, strike(c, length, hz * (1 + touch.split), modes, bend), c.sr, 0, 0.6)
  unit(shape(out, c.sr, (t) => Math.min(1, t / 0.0012)))
  mix(out, hiss(c, Math.min(length, 0.3), touch.knock), c.sr, 0, 1.6)
  if (stop < seconds) shape(out, c.sr, (t) => (t < stop ? 1 : Math.exp((stop - t) / 0.022)))
  return out
}

/** the harmonics, each only as long as it is heard: down to 70 dB under the note */
function strike(c: Band, seconds: number, hz: number, modes: Modes, bend?: Curve): Signal {
  const steps =
    bend &&
    Float64Array.from(
      { length: Math.ceil(seconds * 1000) + 2 },
      (_, i) => hz * 2 ** (bend(i / 1000) / 12),
    )
  const pitch = (t: number) => {
    const i = Math.floor(t * 1000)
    return steps![i]! + (steps![i + 1]! - steps![i]!) * (t * 1000 - i)
  }
  const out = buffer(seconds, c.sr)
  for (let i = 0; i < modes.length; i += 3) {
    const [ratio, amp, tau] = [modes[i]!, modes[i + 1]!, modes[i + 2]!]
    const heard = Math.min(seconds, tau * (8 + Math.log(amp)))
    if (heard <= 0 || ratio * hz > c.sr * 0.42) continue
    const x = steps
      ? tone(Math.round(heard * c.sr), c.sr, (t) => ratio * pitch(t), hit(0, tau))
      : partials(heard, c.sr, ratio * hz, [[1, 1, tau]])
    mix(out, x, c.sr, 0, amp)
  }
  return out
}

/** time, pitch, strength and, when not left to ring, how long it sounds */
export type Pick = [at: number, note: number, force: number, stop?: number]

export function picks(
  c: Band,
  seconds: number,
  name: StringName,
  notes: Pick[],
  options: Pluck = {},
): Signal {
  const out = buffer(seconds, c.sr)
  for (const [at, note, force, stop] of notes) {
    const hard = (options.hard ?? 0) + 5 * (force - 0.8)
    const start = at ? Math.max(0, at + stray(c, 0.003)) : 0
    const x = pluck(c, name, note, seconds - start, {
      ...options,
      hard,
      stop: stop ?? options.stop,
    })
    mix(out, x, c.sr, start, force)
  }
  return out
}

/** the strings of a chord one after another, `gap` seconds apart; a last value stops them */
export const strum = (
  at: number,
  notes: number[],
  force: number,
  gap: number,
  stop?: number,
): Pick[] =>
  notes.map((note, i) => [at + i * gap, note, force * (1 - 0.03 * i), stop && stop - i * gap])

// ── winds and bows ────────────────────────────────────────────────────

/** time, pitch, length, strength; semitones it starts off by; seconds it glides from the last */
export type Blown = [
  at: number,
  note: number,
  length: number,
  force: number,
  scoop?: number,
  glide?: number,
]

export interface Breath {
  /** seconds to speak and to stop */
  rise?: number
  tail?: number
  /** dB each harmonic lies lower when soft, and the seconds the tone takes to open */
  dark?: number
  open?: number
  /** cents, Hz, seconds into a note */
  vibrato?: [depth: number, rate: number, delay: number]
  /** the noise of the air or the bow: Hz, Q, level */
  air?: [number, number, number]
  /** strokes a second of a bow that goes to and fro, and whether it keeps to the others' */
  tremble?: number
  together?: boolean
  cents?: number
}

const TABLE = 2048
const FRAME = 1000

/** a line played in one breath: notes that touch are slurred */
export function line(
  c: Band,
  seconds: number,
  name: WindName,
  notes: Blown[],
  {
    rise = 0.03,
    tail = 0.06,
    dark = 1.2,
    open = 0.05,
    vibrato = [0, 5.4, 0.2],
    air,
    tremble = 0,
    together = false,
    cents = 0,
  }: Breath = {},
): Signal {
  const n = Math.round(seconds * c.sr)
  const frames = Math.ceil(seconds * FRAME) + 2
  const pitch = new Float64Array(frames)
  const force = new Float64Array(frames)
  const bright = new Float64Array(frames)
  const toward = (tau: number) => 1 - Math.exp(-1 / (tau * FRAME))
  let [first, second, light, drift, now] = [0, 0, 0, 0, 0]
  let wave = c.events.next()
  let bow = c.events.next() * (together ? 0.15 : 1)
  for (let i = 0; i < frames; i++) {
    const t = i / FRAME
    while (now + 1 < notes.length && t >= notes[now + 1]![0]) now++
    const [at, note, length, strength, scoop = 0, glide = 0.018] = notes[now]!
    const into = Math.max(0, t - at)
    const before = notes[now - 1]
    const x = Math.min(1, into / glide)
    const from = before && before[0] + before[2] > at - 0.02 ? before[1] : note
    drift += 0.01 * (stray(c, 30) - drift)
    wave += vibrato[1] / FRAME
    bow += (tremble * (1 + stray(c, 0.25))) / FRAME
    const deep = vibrato[0] * Math.min(1, Math.max(0, (into - vibrato[2]) / 0.25))
    pitch[i] =
      note +
      (from - note) * (1 - x * x * (3 - 2 * x)) +
      scoop * Math.exp(-into / 0.045) +
      (cents + drift + deep * Math.sin(2 * Math.PI * wave)) / 100
    const on = t >= at && into < length
    const stroke = tremble ? 0.15 + 0.85 * Math.abs(Math.sin(Math.PI * bow)) : 1
    const k = toward((on ? rise : tail) / 2.5)
    first += k * ((on ? strength * stroke : 0) - first)
    second += k * (first - second)
    light += toward(open) * (Math.min(1, second) - light)
    force[i] = second
    bright[i] = light
  }

  const rows = WINDS[name] as Row[]
  const top = midi(pitch.reduce((most, v) => Math.max(most, v), 0))
  const tables = rows.map((row, r) => {
    // a row is heard up to the next one's pitch
    const highest = Math.min(top, midi(rows[r + 1]?.[0] ?? 127))
    const amps = levels(row).map((db, i) => ((i + 1) * highest < c.sr * 0.47 ? gain(db) : 0))
    const power = Math.sqrt(amps.reduce((sum, v) => sum + v * v, 0))
    return [
      cycle(amps, power),
      cycle(
        amps.map((v, i) => v * gain(-dark * i)),
        power,
      ),
    ] as const
  })
  const out = new Float64Array(n)
  let phase = 0
  for (let j = 0; j < frames - 1; j++) {
    const from = Math.ceil((j * c.sr) / FRAME)
    const to = Math.min(n, Math.ceil(((j + 1) * c.sr) / FRAME))
    if (force[j]! < 1e-5 && force[j + 1]! < 1e-5) continue
    let r = 0
    while (r < rows.length - 1 && pitch[j]! >= rows[r + 1]![0]) r++
    const next = Math.min(rows.length - 1, r + 1)
    const span = rows[next]![0] - rows[r]![0]
    const share = span ? Math.max(0, (pitch[j]! - rows[r]![0]) / span) : 0
    const [[a, softA], [b, softB]] = [tables[r]!, tables[next]!]
    const [step, stepTo] = [midi(pitch[j]!) / c.sr, midi(pitch[j + 1]!) / c.sr]
    for (let i = from; i < to; i++) {
      const s = (i * FRAME) / c.sr - j
      const lit = bright[j]! + s * (bright[j + 1]! - bright[j]!)
      const p = Math.floor(phase * TABLE)
      const q = phase * TABLE - p
      const near =
        (1 - share) * (a[p]! * lit + softA[p]! * (1 - lit)) +
        share * (b[p]! * lit + softB[p]! * (1 - lit))
      const far =
        (1 - share) * (a[p + 1]! * lit + softA[p + 1]! * (1 - lit)) +
        share * (b[p + 1]! * lit + softB[p + 1]! * (1 - lit))
      out[i] = (near + q * (far - near)) * (force[j]! + s * (force[j + 1]! - force[j]!))
      phase += step + s * (stepTo - step)
      if (phase >= 1) phase -= 1
    }
  }
  if (air) {
    const wind = svf(noise(n, c.rng), c.sr, 'band', air[0], air[1])
    const power = Math.sqrt(wind.reduce((sum, v) => sum + v * v, 0) / n)
    shape(wind, c.sr, (t) => force[Math.floor(t * FRAME)]!)
    mix(out, wind, c.sr, 0, air[2] / power)
  }
  return out
}

/** one cycle of harmonics, with a guard point */
function cycle(amps: number[], power: number): Float64Array {
  const table = new Float64Array(TABLE + 1)
  for (const [i, amp] of amps.entries())
    if (amp > 1e-4)
      for (let j = 0; j <= TABLE; j++)
        // spread phases: a row of sines in step would be one sharp spike
        table[j] =
          table[j]! + (amp / power) * Math.sin((2 * Math.PI * (i + 1) * j) / TABLE + i * i * 0.7)
  return table
}

/** several players of one part, none of them quite together or in tune */
export function section(
  c: Band,
  seconds: number,
  name: WindName,
  notes: Blown[],
  players: number,
  breath: Breath = {},
  spread = 7,
): Signal {
  const out = buffer(seconds, c.sr)
  for (let i = 0; i < players; i++) {
    const late = i ? Math.abs(stray(c, 0.016)) : 0
    const mine = notes.map(([at, ...rest]): Blown => [at + late, ...rest])
    const cents = stray(c, spread) + (breath.cents ?? 0)
    mix(
      out,
      line(c, seconds, name, mine, { ...breath, cents, together: i % 2 === 0 }),
      c.sr,
      0,
      players ** -0.7,
    )
  }
  return out
}

// ── the music library's models that need no data ──────────────────────

const KEYS = { epiano: CLASSIC_KEYS.epiano, ...SYNTHS } satisfies Record<string, Voice>

export function key(
  c: Band,
  name: keyof typeof KEYS,
  note: number,
  hold: number,
  force: number,
  changes: Record<string, number> = {},
): Signal {
  const voice: Voice = KEYS[name]
  const p = {
    ...Object.fromEntries(Object.entries(voice.params).map(([id, spec]) => [id, spec.default])),
    ...changes,
  }
  const n = Math.ceil(voice.seconds(p, hold) * c.sr)
  return voice
    .render({ f: midi(note), midi: note, hold, vel: force, p, sr: c.sr, n, rng: c.rng })
    .map((v) => v * force)
}

/** 0 to 1 between `from` and `to`, slow at both ends */
export const ease = (t: number, from: number, to: number) => {
  const x = Math.min(1, Math.max(0, (t - from) / (to - from)))
  return x * x * (3 - 2 * x)
}
/** parts of one length with their gain */
export const blend = (c: Band, seconds: number, ...parts: [Signal, number][]): Signal => {
  const out = buffer(seconds, c.sr)
  for (const [x, gain] of parts) mix(out, x, c.sr, 0, gain)
  return out
}

// ── finishing ─────────────────────────────────────────────────────────

/** rounds the peaks, as tape does: a short sound is then as loud as a long one */
export function soften(x: Signal, amount: number): Signal {
  unit(x)
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(amount * x[i]!)
  return x
}

/** a repeat `time` seconds later, `level` as strong, and so on, each duller */
export function echo(c: Band, x: Signal, time: number, level: number): Signal {
  const d = Math.round(time * c.sr)
  let dull = 0
  const a = 1 - Math.exp((-2 * Math.PI * 2600) / c.sr)
  for (let i = d; i < x.length; i++) {
    dull += a * (x[i - d]! - dull)
    x[i] = x[i]! + level * dull
  }
  return x
}

export const piece = (
  id: string,
  label: string,
  file: string,
  seconds: number,
  tags: string,
  make: (c: Band, seconds: number) => Signal,
): Sfx1Module =>
  sound(id, label, file, seconds, tags, (c, s) =>
    make({ ...c, events: mulberry32(hash32(`notes:${id}`)) }, s),
  )
