// SPDX-License-Identifier: Apache-2.0
/** Drum-kit extras and small percussion (docs/spec/music.md, Instrument families). */
import type { Random } from '../prng'
import {
  bandModel,
  bandTable,
  modeList,
  renderBands,
  sizeBlend,
  tableSeconds,
  type BandModel,
} from './bands'
import { biquad, fadeIn, highpass1, release, type Params, type Voice } from './voice'

const TAU = 2 * Math.PI
const T60 = Math.log(1000)

/** A damped mode, using a rotation recurrence and omitting modes above Nyquist. */
function mode(out: Float64Array, sr: number, f: number, amp: number, seconds: number) {
  if (f >= sr / 2) return
  const c = Math.cos((TAU * f) / sr)
  const s = Math.sin((TAU * f) / sr)
  const loss = Math.exp(-T60 / (seconds * sr))
  let re = 1
  let im = 0
  let a = amp
  for (let i = 0; i < out.length; i++) {
    out[i] = out[i]! + a * im
    const next = re * c - im * s
    im = im * c + re * s
    re = next
    a *= loss
  }
}

function noise(n: number, rng: Random) {
  const out = new Float64Array(n)
  for (let i = 0; i < n; i++) out[i] = 2 * rng.next() - 1
  return out
}

/** A narrow metal resonance driven by noise, with a zero at DC and Nyquist. */
function metalNoise(out: Float64Array, source: Float64Array, sr: number, f: number, q: number) {
  const w = (TAU * f) / sr
  const r = Math.exp(-w / (2 * q))
  const feedback = 2 * r * Math.cos(w)
  const loss = r * r
  const gain = 0.7 * (1 - r)
  let y1 = 0
  let y2 = 0
  for (let i = 0; i < out.length; i++) {
    const y = gain * (source[i]! - (i >= 2 ? source[i - 2]! : 0)) + feedback * y1 - loss * y2
    out[i] = out[i]! + y
    y2 = y1
    y1 = y
  }
}

/** A grain swells to its peak, then loses 60 dB over its decay. */
function grain(out: Float64Array, sr: number, attack: number, seconds: number) {
  const rise = Math.max(1, Math.round(attack * sr))
  const loss = Math.exp(-T60 / (seconds * sr))
  let a = 1
  const end = Math.min(out.length, rise + Math.ceil(4 * seconds * sr))
  for (let i = 0; i < end; i++) {
    out[i] = out[i]! * (i < rise ? i / rise : a)
    if (i >= rise) a *= loss
  }
  out.fill(0, end)
}

/** Repeated contacts followed by a decaying room or metal tail. */
function rattle(
  out: Float64Array,
  sr: number,
  spread: number,
  strokes: number,
  seconds: number,
  burstLength: number,
  burstGain: number,
  tailGain: number,
) {
  const interval = Math.round(spread * sr)
  const last = (Math.round(strokes) - 1) * interval
  const burstLoss = Math.exp(-T60 / (spread * burstLength * sr))
  const tailLoss = Math.exp(-T60 / (seconds * sr))
  for (let hit = 0; hit < Math.round(strokes) - 1; hit++) {
    let burst = burstGain
    const start = hit * interval
    for (let i = start; i < start + interval; i++) {
      out[i] = out[i]! * burst
      burst *= burstLoss
    }
  }
  let burst = burstGain
  let tail = tailGain
  for (let i = last; i < out.length; i++) {
    out[i] = out[i]! * (burst + tail)
    burst = burst > 1e-12 ? burst * burstLoss : 0
    tail *= tailLoss
  }
}

function finish(out: Float64Array, sr: number, level: number) {
  highpass1(out, 20, sr)
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * level
  fadeIn(out, sr, 0.001)
  // Leave one millisecond of exact silence after the terminal fade.
  release(out, sr, out.length / sr - 0.01, 0.009)
  return out
}

/** Finite odd-harmonic series: square-like metal without aliased discontinuities. */
function square(
  out: Float64Array,
  sr: number,
  f: number,
  amp: number,
  seconds: number,
  count: number,
) {
  const modes = Math.min(count, Math.ceil((sr / (2 * f) - 1) / 2))
  const cw = Math.cos((TAU * f) / sr)
  const sw = Math.sin((TAU * f) / sr)
  const loss = Math.exp(-T60 / (seconds * sr))
  let c = 1
  let s = 0
  let envelope = 1
  for (let i = 0; i < out.length; i++) {
    const twoC = 2 * (c * c - s * s)
    let previous = -s
    let current = s
    let gain = envelope
    let sum = 0
    for (let k = 0; k < modes; k++) {
      sum += (current * gain) / (2 * k + 1)
      const next = twoC * current - previous
      previous = current
      current = next
      gain *= envelope * envelope
    }
    out[i] = out[i]! + amp * sum
    const next = c * cw - s * sw
    s = s * cw + c * sw
    c = next
    envelope *= loss
  }
}

const CRASH = 'bands-crash.json'
const RIDE = 'bands-ride.json'
const HIHAT = 'bands-hihat.json'
const RIDE_STROKE: [string, number][] = [['21ride.stick.normal', 1]]
const CRASH_SIZES = [13, 17, 18, 20]

const crashBlend = (p: Params) =>
  sizeBlend(
    CRASH_SIZES.map((size) => `${size}crash.stick.normal`),
    CRASH_SIZES,
    p.size!,
  )

/** The stroke's length at full velocity, its time axis scaled by `decay`. */
const bandSeconds = (file: string, blend: [string, number][], decay: number) =>
  tableSeconds(bandModel(file), bandTable(bandModel(file), blend, 1), decay) + 0.01

/**
 * `brightness` 0.5 is the recording; each step of 0.5 (or of `lean`) tilts by 3 dB per
 * octave from 1 kHz.
 */
function tilt(model: BandModel, table: number[][], p: Params, lean = 0) {
  const slope = (p.brightness! - 0.5) * 6 + 3 * lean
  return table.map((row, b) => {
    const db = slope * Math.log2(model.bands[b]! / 1000)
    return row.map((v) => v + db)
  })
}

function cymbal(
  file: string,
  blend: [string, number][],
  vel: number,
  p: Params,
  sr: number,
  n: number,
  rng: Random,
) {
  const model = bandModel(file)
  const table = tilt(model, bandTable(model, blend, vel), p)
  return finish(renderBands(model, table, [], p.decay!, sr, n, rng, 1), sr, p.level!)
}

const TOMS = 'bands-toms.json'
const KICK = 'bands-kick.json'
const SNARE = 'bands-snare.json'
/**
 * The measured toms by the MIDI pitch their lowest head mode settles to (at mf, or the one
 * strength recorded), low to high.
 */
function tomPitches(model: BandModel): [string, number][] {
  return Object.entries(model.modes ?? {})
    .map(([name, modes]): [string, number] => [
      name,
      69 + 12 * Math.log2(modes[Math.min(1, modes.length - 1)]![0]![1]! / 440),
    ])
    .sort((a, b) => a[1] - b[1])
}
const SNARES = [
  'premier-tight1',
  'premier-tight2',
  'premier-loose',
  'fractanimal1',
  'fractanimal2',
  'kevoy',
]

const kickBlend = (p: Params): [string, number][] => [[`sonor${p.head!}`, 1]]
const snareBlend = (p: Params): [string, number][] => [[SNARES[p.snare! - 1] ?? SNARES[0]!, 1]]

/**
 * A measured drum: the band noise and head modes of `blend` at `vel`. Snares and toms were
 * recorded at one strength only: their timbre leans brighter or darker by 3 dB per octave
 * above 1 kHz from mf to ff or pp (an estimate, not a measurement).
 */
function drum(
  file: string,
  blend: [string, number][],
  vel: number,
  p: Params,
  sr: number,
  n: number,
  rng: Random,
  ratios: number[] = [],
) {
  const model = bandModel(file)
  const lean = model.variants[blend[0]![0]]!.length === 1 ? (vel - 0.6) / 0.4 : 0
  const table = tilt(model, bandTable(model, blend, vel), p, lean)
  const modes = modeList(model, blend, vel, ratios)
  return finish(renderBands(model, table, modes, p.decay!, sr, n, rng, 1), sr, p.level!)
}

type HiHatStroke = 'closed' | 'foot' | 'open'

const hiHatStroke = (midi: number): HiHatStroke =>
  midi % 12 === 8 ? 'foot' : midi % 12 === 10 ? 'open' : 'closed'

/**
 * An open hi-hat (only the closed stick stroke and the foot were recorded): the measured
 * stroke whose plates are not held together, so after 10 ms it decays six times slower.
 */
function open(model: BandModel, table: number[][]) {
  const at = (row: number[], t: number) => {
    const k = Math.max(0, model.times.findIndex((time) => time >= t) - 1)
    const [t0, t1] = [model.times[k]!, model.times[k + 1] ?? model.times[k]!]
    return t1 === t0 ? row[k]! : row[k]! + ((row[k + 1]! - row[k]!) * (t - t0)) / (t1 - t0)
  }
  for (const [b, row] of table.entries()) {
    const measured = row.slice()
    model.times.forEach((t, k) => {
      if (t > 0.01) table[b]![k] = at(measured, 0.01 + (t - 0.01) / 6)
    })
  }
}

export const KIT = {
  clap: {
    group: 'percussion',
    author: 'GPT 6 Astra high',
    range: [0, 127],
    drum: true,
    params: {
      tone: { default: 1250, min: 700, max: 2500, step: 10, unit: 'Hz' },
      spread: { default: 0.01, min: 0.006, max: 0.025, step: 0.001, unit: 's' },
      decay: { default: 0.24, min: 0.08, max: 0.8, step: 0.01, unit: 's' },
      body: { default: 0.4, min: 0, max: 1, step: 0.01, unit: '' },
      resonance: { default: 0.8, min: 0.4, max: 2, step: 0.05, unit: '' },
      stroke: { default: 3, min: 2, max: 5, step: 1, unit: '' },
      level: { default: 1.2, min: 0.1, max: 1.5, step: 0.01, unit: '' },
    },
    seconds: (p) => (p.stroke! - 1) * p.spread! + p.decay! + 0.01,
    render({ p, sr, n, rng, vel }) {
      // Separate palms make quick noise bursts; the final burst excites the room tail.
      const out = noise(n, rng)
      biquad(out, 'bandpass', p.tone! * (0.85 + 0.15 * vel), p.resonance!, sr)
      rattle(out, sr, p.spread!, p.stroke!, p.decay!, 0.7, 1, p.body!)
      return finish(out, sr, p.level!)
    },
  },
  shaker: {
    group: 'percussion',
    author: 'GPT 6 Astra high',
    range: [0, 127],
    drum: true,
    params: {
      tone: { default: 6500, min: 3000, max: 10000, step: 100, unit: 'Hz' },
      attack: { default: 0.025, min: 0.005, max: 0.1, step: 0.001, unit: 's' },
      decay: { default: 0.16, min: 0.06, max: 0.5, step: 0.01, unit: 's' },
      resonance: { default: 0.8, min: 0.4, max: 2, step: 0.05, unit: '' },
      level: { default: 0.85, min: 0.1, max: 1.2, step: 0.01, unit: '' },
    },
    seconds: (p) => p.attack! + p.decay! + 0.01,
    render({ p, sr, n, rng, vel }) {
      // The grains gather into a high-frequency swish before falling away.
      const out = noise(n, rng)
      biquad(out, 'bandpass', p.tone! * (0.85 + 0.15 * vel), p.resonance!, sr)
      grain(out, sr, p.attack!, p.decay!)
      return finish(out, sr, p.level!)
    },
  },
  tambourine: {
    group: 'percussion',
    author: 'GPT 6 Astra high',
    range: [0, 127],
    drum: true,
    params: {
      tone: { default: 4300, min: 2500, max: 6500, step: 100, unit: 'Hz' },
      spread: { default: 0.014, min: 0.008, max: 0.04, step: 0.001, unit: 's' },
      decay: { default: 0.75, min: 0.2, max: 2, step: 0.01, unit: 's' },
      resonance: { default: 8, min: 3, max: 20, step: 0.1, unit: '' },
      stroke: { default: 3, min: 2, max: 5, step: 1, unit: '' },
      noise: { default: 0.3, min: 0, max: 0.7, step: 0.01, unit: '' },
      level: { default: 1.2, min: 0.1, max: 1.5, step: 0.01, unit: '' },
    },
    seconds: (p) => (p.stroke! - 1) * p.spread! + p.decay! + 0.01,
    render({ p, sr, n, rng, vel }) {
      // Four metal resonances colour a rattling noise excitation from loose zils.
      const source = noise(n, rng)
      const out = new Float64Array(n)
      for (const ratio of [1, 1.32, 1.71, 2.03])
        metalNoise(out, source, sr, p.tone! * ratio, p.resonance!)
      highpass1(source, p.tone!, sr)
      for (let i = 0; i < n; i++) out[i] = out[i]! + source[i]! * p.noise! * vel
      rattle(out, sr, p.spread!, p.stroke!, p.decay!, 2, 0.6, 0.5)
      return finish(out, sr, p.level!)
    },
  },
  toms: {
    group: 'percussion',
    author: 'Claude Opus 5.5',
    source:
      'Freesound CC0: Gretsch Catalina Maple 8", 12", 14" floor (bigjoedrummer), Pearl MLX 16" floor (stuntstudio), floor tom (kiddinla), high and low tom (johnnydekk)',
    data: [TOMS],
    range: [0, 127],
    drum: true,
    params: {
      tune: { default: 0, min: -12, max: 12, step: 1, unit: '' },
      decay: { default: 1, min: 0.3, max: 2, step: 0.05, unit: '' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.8, min: 0.1, max: 1, step: 0.01, unit: '' },
    },
    // the longest tom decides; render() picks the toms by the note
    seconds: (p) =>
      Math.max(
        ...Object.keys(bandModel(TOMS).variants).map((name) =>
          bandSeconds(TOMS, [[name, 1]], p.decay!),
        ),
      ),
    render({ midi, p, sr, n, rng, vel }) {
      // The measured tom nearest the note's pitch, its head modes retuned to the note.
      const pitch = midi + p.tune!
      const [name, at] = tomPitches(bandModel(TOMS)).reduce((best, tom) =>
        Math.abs(tom[1] - pitch) < Math.abs(best[1] - pitch) ? tom : best,
      )
      const blend: [string, number][] = [[name, 1]]
      const ratios = [2 ** ((pitch - at) / 12)]
      return drum(TOMS, blend, vel, p, sr, n, rng, ratios)
    },
  },
  kickDrum: {
    group: 'percussion',
    author: 'Claude Opus 5.5',
    source: 'Freesound CC0: Sonor kick drum, three heads, six pressures (gerudobombshell)',
    data: [KICK],
    range: [0, 127],
    drum: true,
    params: {
      head: { default: 2, min: 1, max: 3, step: 1, unit: '' },
      decay: { default: 1, min: 0.3, max: 2, step: 0.05, unit: '' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.9, min: 0.1, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p) => bandSeconds(KICK, kickBlend(p), p.decay!),
    render({ p, sr, n, rng, vel }) {
      return drum(KICK, kickBlend(p), vel, p, sr, n, rng)
    },
  },
  snareDrum: {
    group: 'percussion',
    author: 'Claude Opus 5.5',
    source:
      'Freesound CC0: Premier Artist Maple tight and loose (bigjoedrummer), acoustic snares (johnnydekk, KEVOY)',
    data: [SNARE],
    range: [0, 127],
    drum: true,
    params: {
      snare: { default: 1, min: 1, max: 6, step: 1, unit: '' },
      decay: { default: 1, min: 0.3, max: 2, step: 0.05, unit: '' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.85, min: 0.1, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p) => bandSeconds(SNARE, snareBlend(p), p.decay!),
    render({ p, sr, n, rng, vel }) {
      return drum(SNARE, snareBlend(p), vel, p, sr, n, rng)
    },
  },
  crash: {
    group: 'percussion',
    author: 'Claude Opus 5.5',
    source: 'University of Iowa MIS, Cymbals: 13", 17", 18" and 20" crash, stick',
    data: [CRASH],
    range: [0, 127],
    drum: true,
    params: {
      size: { default: 18, min: 13, max: 20, step: 1, unit: '' },
      decay: { default: 1, min: 0.3, max: 1.3, step: 0.05, unit: '' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.8, min: 0.1, max: 1.2, step: 0.01, unit: '' },
    },
    seconds: (p) => bandSeconds(CRASH, crashBlend(p), p.decay!),
    render({ p, sr, n, rng, vel }) {
      // Measured band levels over time between the two nearest cymbal sizes.
      return cymbal(CRASH, crashBlend(p), vel, p, sr, n, rng)
    },
  },
  ride: {
    group: 'percussion',
    author: 'Claude Opus 5.5',
    source: 'University of Iowa MIS, Cymbals: 21" ride, stick',
    data: [RIDE],
    range: [0, 127],
    drum: true,
    params: {
      decay: { default: 1, min: 0.3, max: 1.3, step: 0.05, unit: '' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.75, min: 0.1, max: 1.2, step: 0.01, unit: '' },
    },
    seconds: (p) => bandSeconds(RIDE, RIDE_STROKE, p.decay!),
    render({ p, sr, n, rng, vel }) {
      return cymbal(RIDE, RIDE_STROKE, vel, p, sr, n, rng)
    },
  },
  hiHat: {
    group: 'percussion',
    author: 'Claude Opus 5.5',
    source: 'University of Iowa MIS, Cymbals: hi-hat, stick and foot close',
    data: [HIHAT],
    range: [0, 127],
    drum: true,
    params: {
      decay: { default: 1, min: 0.3, max: 1.3, step: 0.05, unit: '' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.75, min: 0.1, max: 1.2, step: 0.01, unit: '' },
    },
    // the open stroke lasts longest; render() picks the stroke by the note
    seconds: (p) => Math.min(9, 6 * bandSeconds(HIHAT, [['hihat.normal', 1]], p.decay!)),
    render({ midi, p, sr, n, rng, vel }) {
      // F♯ closed, G♯ the foot, A♯ open (as General MIDI 42, 44, 46); other notes closed.
      const stroke = hiHatStroke(midi)
      const model = bandModel(HIHAT)
      const table = bandTable(
        model,
        [[stroke === 'foot' ? 'hihat.footclose' : 'hihat.normal', 1]],
        vel,
      )
      if (stroke === 'open') open(model, table)
      return finish(
        renderBands(model, tilt(model, table, p), [], p.decay!, sr, n, rng, 1),
        sr,
        p.level!,
      )
    },
  },
  cowbell: {
    group: 'percussion',
    author: 'GPT 6 Astra high',
    range: [0, 127],
    drum: true,
    params: {
      tone: { default: 540, min: 350, max: 800, step: 1, unit: 'Hz' },
      ratio: { default: 1.4815, min: 1.2, max: 1.8, step: 0.0001, unit: '' },
      decay: { default: 0.3, min: 0.1, max: 0.8, step: 0.01, unit: 's' },
      harmonics: { default: 5, min: 2, max: 8, step: 1, unit: '' },
      resonance: { default: 0.7, min: 0.4, max: 2, step: 0.05, unit: '' },
      level: { default: 0.9, min: 0.1, max: 1.2, step: 0.01, unit: '' },
    },
    seconds: (p) => p.decay! + 0.01,
    render({ p, sr, n, vel }) {
      // Two band-limited square-like tones through the hollow bell's broad resonance.
      const out = new Float64Array(n)
      for (const ratio of [1, p.ratio!])
        square(out, sr, p.tone! * ratio, 0.48, p.decay!, Math.round(p.harmonics!))
      biquad(out, 'bandpass', p.tone! * Math.sqrt(p.ratio!) * (0.9 + 0.1 * vel), p.resonance!, sr)
      return finish(out, sr, p.level!)
    },
  },
  woodblock: {
    group: 'percussion',
    author: 'GPT 6 Astra high',
    range: [0, 127],
    drum: true,
    params: {
      tone: { default: 1400, min: 800, max: 2400, step: 10, unit: 'Hz' },
      decay: { default: 0.12, min: 0.04, max: 0.3, step: 0.01, unit: 's' },
      body: { default: 0.35, min: 0, max: 0.6, step: 0.01, unit: '' },
      ratio: { default: 1.47, min: 1.2, max: 2.2, step: 0.01, unit: '' },
      noise: { default: 0.08, min: 0, max: 0.4, step: 0.01, unit: '' },
      level: { default: 0.8, min: 0.1, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p) => p.decay! + 0.01,
    render({ p, sr, n, rng, vel }) {
      // Two strongly damped wooden cavity modes and a brief mallet click.
      const out = noise(n, rng)
      biquad(out, 'bandpass', p.tone! * 2, 0.7, sr)
      grain(out, sr, 0.001, p.decay! * 0.1)
      for (let i = 0; i < n; i++) out[i] = out[i]! * p.noise! * vel
      mode(out, sr, p.tone!, 0.75, p.decay!)
      mode(out, sr, p.tone! * p.ratio!, p.body!, p.decay! * 0.65)
      return finish(out, sr, p.level!)
    },
  },
  triangle: {
    group: 'percussion',
    author: 'GPT 6 Astra high',
    range: [0, 127],
    drum: true,
    params: {
      tone: { default: 3000, min: 1800, max: 5000, step: 10, unit: 'Hz' },
      decay: { default: 2.8, min: 0.8, max: 6, step: 0.1, unit: 's' },
      body: { default: 0.35, min: 0, max: 0.7, step: 0.01, unit: '' },
      ratio: { default: 1.47, min: 1.3, max: 1.8, step: 0.01, unit: '' },
      stroke: { default: 0.15, min: 0, max: 0.6, step: 0.01, unit: '' },
      level: { default: 0.8, min: 0.1, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p) => p.decay! + 0.01,
    render({ p, sr, n, rng, vel }) {
      // A long high steel mode, inharmonic companions, and a hard beater ping.
      const out = noise(n, rng)
      highpass1(out, p.tone!, sr)
      grain(out, sr, 0.001, 0.006)
      for (let i = 0; i < n; i++) out[i] = out[i]! * p.stroke! * vel
      mode(out, sr, p.tone!, 0.64, p.decay!)
      const ratios = [p.ratio!, p.ratio! ** 2, p.ratio! ** 2 + 0.7]
      for (let k = 0; k < ratios.length; k++)
        mode(out, sr, p.tone! * ratios[k]!, p.body! / (k + 2), p.decay! / (1.3 + k * 0.3))
      return finish(out, sr, p.level!)
    },
  },
} satisfies Record<string, Voice>
