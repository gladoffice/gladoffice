// SPDX-License-Identifier: Apache-2.0
/**
 * The Effects menu (docs/spec/audio.md, Editor › Effects): each effect's settings and how
 * it runs. Noise reduction and tempo and pitch load their code on first use.
 */
import {
  eq,
  fadeIn,
  fadeOut,
  gain,
  matchLoudness,
  normalize,
  removeSilence,
  reverse,
  type Channels,
} from '@gladoffice/audio-core'
import type { Key } from './i18n'

export type EffectId =
  | 'gain'
  | 'normalize'
  | 'fadeIn'
  | 'fadeOut'
  | 'loudness'
  | 'noise'
  | 'removeSilence'
  | 'tempo'
  | 'pitch'
  | 'eq'
  | 'reverse'

export interface Param {
  key: Key
  min: number
  max: number
  step: number
  value: number
}

export interface Effect {
  id: EffectId
  params: Param[]
  run(channels: Channels, rate: number, values: number[], profile?: Channels): Promise<Channels>
}

const p = (key: Key, min: number, max: number, step: number, value: number): Param => ({
  key,
  min,
  max,
  step,
  value,
})

export const EFFECTS: Effect[] = [
  { id: 'gain', params: [p('gainDb', -24, 24, 0.5, 3)], run: async (c, _r, [db]) => gain(c, db!) },
  {
    id: 'normalize',
    params: [p('peakDb', -12, 0, 0.1, -1)],
    run: async (c, _r, [db]) => normalize(c, db!),
  },
  { id: 'fadeIn', params: [], run: async (c) => fadeIn(c) },
  { id: 'fadeOut', params: [], run: async (c) => fadeOut(c) },
  {
    id: 'loudness',
    params: [p('targetLufs', -36, -6, 0.5, -16)],
    run: async (c, r, [lufs]) => matchLoudness(c, r, lufs!),
  },
  {
    id: 'noise',
    params: [p('reductionDb', 6, 48, 1, 24)],
    run: async (c, r, [db], profile) =>
      (await import('@gladoffice/audio-core/noise')).reduceNoise(c, r, profile!, db),
  },
  {
    id: 'removeSilence',
    params: [p('thresholdDb', -80, -20, 1, -50), p('minLength', 0.1, 5, 0.1, 0.5)],
    run: async (c, r, [db, seconds]) => removeSilence(c, r, db!, seconds!),
  },
  {
    id: 'tempo',
    params: [p('speed', 50, 200, 1, 110)],
    run: async (c, r, [speed]) =>
      (await import('@gladoffice/audio-core/stretch')).tempo(c, r, speed! / 100),
  },
  {
    id: 'pitch',
    params: [p('semitones', -12, 12, 1, 2)],
    run: async (c, r, [semitones]) =>
      (await import('@gladoffice/audio-core/stretch')).pitch(c, r, semitones!),
  },
  {
    id: 'eq',
    params: (['eqLow', 'eqLowMid', 'eqMid', 'eqHighMid', 'eqHigh'] as const).map((k) =>
      p(k, -12, 12, 0.5, 0),
    ),
    run: async (c, r, gains) => eq(c, r, gains),
  },
  { id: 'reverse', params: [], run: async (c) => reverse(c) },
]
