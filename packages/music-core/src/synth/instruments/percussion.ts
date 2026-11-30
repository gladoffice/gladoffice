// SPDX-License-Identifier: Apache-2.0
/** Taiko, timpani, gong and steelpan (docs/spec/music.md, Instrument families). */
import { bandModel, bandTable, modeList, renderBands, sizeBlend, tableSeconds, tilt } from './bands'
import { percussionModel, percussionNote, pitchedBands } from './percussion-modal'
import { highpass1, release, type Voice } from './voice'

const GONG = 'bands-gong.json'
/** The measured gongs by diameter (inches): the 20" one is a wind gong, the rest tam-tams. */
const GONGS: [number, string][] = [
  [20, '20windgong'],
  [22, '22tamtam'],
  [28, '28tamtam'],
  [40, '40tamtam'],
]
const gongBlend = (size: number) =>
  sizeBlend(
    GONGS.map(([, name]) => name),
    GONGS.map(([inches]) => inches),
    size,
  )

export const PERCUSSION = {
  taiko: {
    group: 'percussion',
    author: 'GPT 6.1 Sol xhigh',
    source:
      "Wikimedia Commons CC0, Scott Harding's Taiko, Singapore Wind Symphony Percussion Ensemble",
    data: ['bands-percussion-taiko.json'],
    range: [0, 127],
    drum: true,
    params: {
      pitch: { default: 291, min: 50, max: 360, step: 1, unit: 'Hz' },
      decay: { default: 3.8, min: 1, max: 7.5, step: 0.1, unit: 's' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      noise: { default: 0.25, min: 0, max: 0.6, step: 0.01, unit: '' },
      body: { default: 0.2, min: 0, max: 0.5, step: 0.01, unit: '' },
      level: { default: 0.85, min: 0.2, max: 1, step: 0.01, unit: '' },
      release: { default: 0.12, min: 0.02, max: 0.5, step: 0.01, unit: 's' },
    },
    seconds: (p) => p.decay! + p.release!,
    render(v) {
      const { p } = v
      const model = bandModel('bands-percussion-taiko.json')
      const blend: [string, number][] = [['taiko', 1]]
      const ratio = p.pitch! / 291
      const pitched = pitchedBands(model, ratio)
      const table = tilt(model, bandTable(model, blend, v.vel), (p.brightness! - 0.5) * 6).map(
        (row) => row.map((db) => db + 20 * Math.log10(Math.max(0.001, p.noise! / 0.25))),
      )
      const modes = modeList(model, blend, v.vel, [ratio]).map((mode) => {
        const copy = [...mode]
        copy[3] = copy[3]! + 20 * Math.log10(Math.max(0.001, p.body! / 0.2))
        return copy
      })
      const out = renderBands(pitched, table, modes, p.decay! / 3.8, v.sr, v.n, v.rng, p.level!)
      highpass1(out, 20, v.sr)
      const peak = out.reduce((loudest, value) => Math.max(loudest, Math.abs(value)), 0)
      for (let i = 0; i < out.length; i++) out[i] = (out[i]! * p.level!) / (peak || 1)
      release(out, v.sr, p.decay!, p.release!)
      return out
    },
  },
  timpani: {
    group: 'percussion',
    author: 'GPT 6.1 Sol xhigh',
    source: 'Wikimedia Commons CC0, spt3125, 64 cm timpani, yarn mallet, centre strike',
    data: ['modal-timpani.json'],
    range: [40, 60],
    params: {
      attack: { default: 0.004, min: 0.001, max: 0.02, step: 0.001, unit: 's' },
      decay: { default: 4.8, min: 1, max: 8, step: 0.1, unit: 's' },
      release: { default: 0.15, min: 0.03, max: 0.6, step: 0.01, unit: 's' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      body: { default: 0.12, min: 0, max: 0.25, step: 0.01, unit: '' },
      noise: { default: 0.1, min: 0, max: 0.4, step: 0.01, unit: '' },
      strike: { default: 0.75, min: 0, max: 0.9, step: 0.01, unit: '' },
      level: { default: 0.85, min: 0.2, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render(v) {
      const { p, hold } = v
      return percussionNote(v, percussionModel('modal-timpani.json'), {
        stretch: p.decay! / 4.8,
        brightness: p.brightness!,
        noise: p.noise! / 0.1,
        body: p.body! / 0.12,
        strike: p.strike!,
        level: p.level!,
        attack: p.attack!,
        stop: Math.min(hold, p.decay!),
        release: p.release!,
      })
    },
  },
  gong: {
    group: 'percussion',
    author: 'Claude Opus 5.5 medium',
    source: 'University of Iowa MIS, Gongs/Tamtams: 20" wind gong, 22", 28" and 40" tam-tams',
    data: [GONG],
    range: [0, 127],
    drum: true,
    params: {
      size: { default: 28, min: 20, max: 40, step: 1, unit: '' },
      decay: { default: 1, min: 0.3, max: 1.15, step: 0.05, unit: '' },
      level: { default: 0.85, min: 0.2, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p) =>
      tableSeconds(bandModel(GONG), bandTable(bandModel(GONG), gongBlend(p.size!), 1), p.decay!) +
      0.01,
    render({ p, vel, sr, n, rng }) {
      // Measured band levels over time (the tam-tam's bloom into its high shimmer).
      const model = bandModel(GONG)
      const out = renderBands(
        model,
        bandTable(model, gongBlend(p.size!), vel),
        [],
        p.decay!,
        sr,
        n,
        rng,
        p.level!,
      )
      highpass1(out, 20, sr)
      release(out, sr, n / sr - 0.01, 0.009)
      return out
    },
  },
  steelpan: {
    group: 'percussion',
    author: 'GPT 6.1 Sol xhigh',
    source:
      'Jack Learman jSteelDrum v2, hand-made Trinidad steelpan, CC0 / Unlicense public domain',
    data: ['modal-steelpan.json'],
    range: [60, 89],
    params: {
      attack: { default: 0.003, min: 0.001, max: 0.02, step: 0.001, unit: 's' },
      decay: { default: 3, min: 0.5, max: 6, step: 0.1, unit: 's' },
      release: { default: 0.12, min: 0.02, max: 0.6, step: 0.01, unit: 's' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      body: { default: 0.16, min: 0, max: 0.5, step: 0.01, unit: '' },
      noise: { default: 0.08, min: 0, max: 0.3, step: 0.01, unit: '' },
      level: { default: 0.85, min: 0.2, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render(v) {
      const { p, hold } = v
      return percussionNote(v, percussionModel('modal-steelpan.json'), {
        stretch: p.decay! / 3,
        brightness: p.brightness!,
        noise: p.noise! / 0.2,
        noiseDecay: 0.12,
        body: p.body! / 0.16,
        level: p.level!,
        attack: p.attack!,
        stop: Math.min(hold, p.decay!),
        release: p.release!,
      })
    },
  },
} satisfies Record<string, Voice>
