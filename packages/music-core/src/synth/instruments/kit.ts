// SPDX-License-Identifier: Apache-2.0
/**
 * The drum kit, cymbals and small percussion (docs/spec/music.md, Instrument families),
 * each a measured stroke (bands.ts) from recordings.
 */
import type { Random } from '../prng'
import {
  bandModel,
  bandTable,
  renderBands,
  sizeBlend,
  stroke,
  strokeSeconds,
  tilt,
  type BandModel,
} from './bands'
import { fadeIn, highpass1, release, type Params, type Voice } from './voice'

function finish(out: Float64Array, sr: number, level: number) {
  highpass1(out, 20, sr)
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * level
  fadeIn(out, sr, 0.001)
  // Leave one millisecond of exact silence after the terminal fade.
  release(out, sr, out.length / sr - 0.01, 0.009)
  return out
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

/** A measured stroke of `blend` (bands.ts `stroke`), finished at the preset's level. */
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
  return finish(stroke(file, blend, vel, p.brightness!, p.decay!, sr, n, rng, ratios), sr, p.level!)
}

const CLAP = 'bands-clap.json'
const SHAKER = 'bands-shaker.json'
const TAMBOURINE = 'bands-tambourine.json'
const COWBELL = 'bands-cowbell.json'
const WOODBLOCK = 'bands-woodblock.json'
const TRIANGLE = 'bands-triangle.json'
const WOODBLOCKS = [5.5, 6.5, 7, 8.5, 10]
const woodblockBlend = (p: Params) =>
  sizeBlend(
    WOODBLOCKS.map((size) => `${size}wb`),
    WOODBLOCKS,
    p.size!,
  )
const triangleBlend = (p: Params) => sizeBlend(['6triangle', '8triangle'], [6, 8], p.size!)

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
    author: 'Claude Opus 5.5 medium',
    source:
      'Wikimedia Commons CC0: Palmas sevillanas (flamenco clapping), 160 BPM, by Santiago Sánchez Cifuentes',
    data: [CLAP],
    range: [0, 127],
    drum: true,
    params: {
      decay: { default: 1, min: 0.3, max: 2, step: 0.05, unit: '' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.85, min: 0.1, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p) => strokeSeconds(CLAP, [['clap', 1]], p.decay!),
    render({ p, sr, n, rng, vel }) {
      return drum(CLAP, [['clap', 1]], vel, p, sr, n, rng)
    },
  },
  shaker: {
    group: 'percussion',
    author: 'Claude Opus 5.5 medium',
    source: 'Wikimedia Commons public domain: Caxixi, by Freddythehat',
    data: [SHAKER],
    range: [0, 127],
    drum: true,
    params: {
      decay: { default: 1, min: 0.3, max: 2, step: 0.05, unit: '' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.85, min: 0.1, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p) => strokeSeconds(SHAKER, [['caxixi', 1]], p.decay!),
    render({ p, sr, n, rng, vel }) {
      return drum(SHAKER, [['caxixi', 1]], vel, p, sr, n, rng)
    },
  },
  tambourine: {
    group: 'percussion',
    author: 'Claude Opus 5.5 medium',
    source: 'University of Iowa MIS, Tambourines: three tambourines, normal stroke',
    data: [TAMBOURINE],
    range: [0, 127],
    drum: true,
    params: {
      variant: { default: 1, min: 1, max: 3, step: 1, unit: '' },
      decay: { default: 1, min: 0.3, max: 2, step: 0.05, unit: '' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.8, min: 0.1, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p) => strokeSeconds(TAMBOURINE, [[`tambourine${p.variant!}.normal`, 1]], p.decay!),
    render({ p, sr, n, rng, vel }) {
      return drum(TAMBOURINE, [[`tambourine${p.variant!}.normal`, 1]], vel, p, sr, n, rng)
    },
  },
  toms: {
    group: 'percussion',
    author: 'Claude Opus 5.5 medium',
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
          strokeSeconds(TOMS, [[name, 1]], p.decay!),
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
    author: 'Claude Opus 5.5 medium',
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
    seconds: (p) => strokeSeconds(KICK, kickBlend(p), p.decay!),
    render({ p, sr, n, rng, vel }) {
      return drum(KICK, kickBlend(p), vel, p, sr, n, rng)
    },
  },
  snareDrum: {
    group: 'percussion',
    author: 'Claude Opus 5.5 medium',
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
    seconds: (p) => strokeSeconds(SNARE, snareBlend(p), p.decay!),
    render({ p, sr, n, rng, vel }) {
      return drum(SNARE, snareBlend(p), vel, p, sr, n, rng)
    },
  },
  crash: {
    group: 'percussion',
    author: 'Claude Opus 5.5 medium',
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
    seconds: (p) => strokeSeconds(CRASH, crashBlend(p), p.decay!),
    render({ p, sr, n, rng, vel }) {
      // Measured band levels over time between the two nearest cymbal sizes.
      return drum(CRASH, crashBlend(p), vel, p, sr, n, rng)
    },
  },
  ride: {
    group: 'percussion',
    author: 'Claude Opus 5.5 medium',
    source: 'University of Iowa MIS, Cymbals: 21" ride, stick',
    data: [RIDE],
    range: [0, 127],
    drum: true,
    params: {
      decay: { default: 1, min: 0.3, max: 1.3, step: 0.05, unit: '' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.75, min: 0.1, max: 1.2, step: 0.01, unit: '' },
    },
    seconds: (p) => strokeSeconds(RIDE, RIDE_STROKE, p.decay!),
    render({ p, sr, n, rng, vel }) {
      return drum(RIDE, RIDE_STROKE, vel, p, sr, n, rng)
    },
  },
  hiHat: {
    group: 'percussion',
    author: 'Claude Opus 5.5 medium',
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
    seconds: (p) => Math.min(9, 6 * strokeSeconds(HIHAT, [['hihat.normal', 1]], p.decay!)),
    render({ midi, p, sr, n, rng, vel }) {
      // F♯ closed, G♯ the foot, A♯ open (as General MIDI 42, 44, 46); other notes closed.
      const kind = hiHatStroke(midi)
      const model = bandModel(HIHAT)
      const table = bandTable(
        model,
        [[kind === 'foot' ? 'hihat.footclose' : 'hihat.normal', 1]],
        vel,
      )
      if (kind === 'open') open(model, table)
      return finish(
        renderBands(
          model,
          tilt(model, table, (p.brightness! - 0.5) * 6),
          [],
          p.decay!,
          sr,
          n,
          rng,
          1,
        ),
        sr,
        p.level!,
      )
    },
  },
  cowbell: {
    group: 'percussion',
    author: 'Claude Opus 5.5 medium',
    source: 'Wikimedia Commons public domain: Cowbell, by Freddythehat',
    data: [COWBELL],
    range: [0, 127],
    drum: true,
    params: {
      decay: { default: 1, min: 0.3, max: 2, step: 0.05, unit: '' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.85, min: 0.1, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p) => strokeSeconds(COWBELL, [['cowbell', 1]], p.decay!),
    render({ p, sr, n, rng, vel }) {
      return drum(COWBELL, [['cowbell', 1]], vel, p, sr, n, rng)
    },
  },
  woodblock: {
    group: 'percussion',
    author: 'Claude Opus 5.5 medium',
    source: 'University of Iowa MIS, Hand Percussion: 5.5", 6.5", 7", 8.5" and 10" woodblocks',
    data: [WOODBLOCK],
    range: [0, 127],
    drum: true,
    params: {
      size: { default: 7, min: 5.5, max: 10, step: 0.5, unit: '' },
      decay: { default: 1, min: 0.3, max: 2, step: 0.05, unit: '' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.8, min: 0.1, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p) => strokeSeconds(WOODBLOCK, woodblockBlend(p), p.decay!),
    render({ p, sr, n, rng, vel }) {
      return drum(WOODBLOCK, woodblockBlend(p), vel, p, sr, n, rng)
    },
  },
  triangle: {
    group: 'percussion',
    author: 'Claude Opus 5.5 medium',
    source: 'University of Iowa MIS, Hand Percussion: 6" and 8" triangles',
    data: [TRIANGLE],
    range: [0, 127],
    drum: true,
    params: {
      size: { default: 8, min: 6, max: 8, step: 0.5, unit: '' },
      decay: { default: 1, min: 0.3, max: 2, step: 0.05, unit: '' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.8, min: 0.1, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p) => strokeSeconds(TRIANGLE, triangleBlend(p), p.decay!),
    render({ p, sr, n, rng, vel }) {
      return drum(TRIANGLE, triangleBlend(p), vel, p, sr, n, rng)
    },
  },
} satisfies Record<string, Voice>
