// SPDX-License-Identifier: Apache-2.0
/**
 * The Effects menu (docs/spec/audio.md, Editor › Effects): each effect's settings and the
 * op of the shared catalogue it runs (`@gladoffice/audio-core/ops`), which loads noise
 * reduction and tempo and pitch on first use.
 */
import type { AudioOpName } from '@gladoffice/audio-core/ops'
import type { Key } from './i18n'

export type EffectId =
  | 'gain'
  | 'normalize'
  | 'fadeIn'
  | 'fadeOut'
  | 'crossfade'
  | 'loudness'
  | 'noise'
  | 'removeSilence'
  | 'tempo'
  | 'pitch'
  | 'eq'
  | 'reverse'
  | 'compressor'
  | 'limiter'
  | 'reverb'
  | 'echo'
  | 'highPass'
  | 'lowPass'
  | 'declick'
  | 'toMono'
  | 'swapChannels'
  | 'balance'
  | 'changeSpeed'
  | 'envelope'

export interface Param {
  key: Key
  /** the op's field */
  field: string
  min: number
  max: number
  step: number
  value: number
  /** drawn inside the field, never in its label (docs/spec/shell.md, Units inside number fields) */
  unit?: ParamUnit
}

type ParamUnit = 's' | 'ms' | '%'

export interface Effect {
  id: EffectId
  op: AudioOpName
  params: Param[]
  /**
   * its dialog leaves the waveform free, for a place picked there while it is open: the
   * noise sample, the cursor where two parts meet (docs/spec/audio.md, Effects)
   */
  modeless?: true
  /** fields the op always takes from this entry (one op, several menu rows) */
  fixed?: Record<string, unknown>
}

const p = (
  key: Key,
  field: string,
  min: number,
  max: number,
  step: number,
  value: number,
  unit?: ParamUnit,
): Param => ({ key, field, min, max, step, value, ...(unit ? { unit } : {}) })

/** the effect's op with these settings, on the selection */
export const effectOp = (effect: Effect, values: number[]) => ({
  op: effect.op,
  ...effect.fixed,
  ...Object.fromEntries(effect.params.map((param, i) => [param.field, values[i]])),
})

export const EFFECTS: Effect[] = [
  { id: 'gain', op: 'gain', params: [p('gainDb', 'db', -24, 24, 0.5, 3)] },
  { id: 'normalize', op: 'normalize', params: [p('peakDb', 'peakDb', -12, 0, 0.1, -1)] },
  { id: 'fadeIn', op: 'fadeIn', params: [] },
  { id: 'fadeOut', op: 'fadeOut', params: [] },
  {
    id: 'crossfade',
    op: 'crossfade',
    params: [p('crossfadeLength', 'length', 0.01, 10, 0.05, 0.5, 's')],
    modeless: true,
  },
  { id: 'loudness', op: 'loudnessMatch', params: [p('targetLufs', 'lufs', -36, -6, 0.5, -16)] },
  {
    id: 'noise',
    op: 'noiseReduction',
    params: [p('reductionDb', 'reductionDb', 6, 48, 1, 24)],
    modeless: true,
  },
  {
    id: 'removeSilence',
    op: 'removeSilence',
    params: [
      p('thresholdDb', 'thresholdDb', -80, -20, 1, -50),
      p('minLength', 'minLength', 0.1, 5, 0.1, 0.5, 's'),
    ],
  },
  { id: 'tempo', op: 'tempo', params: [p('speed', 'speed', 50, 200, 1, 110, '%')] },
  { id: 'pitch', op: 'pitch', params: [p('semitones', 'semitones', -12, 12, 1, 2)] },
  {
    id: 'eq',
    op: 'eq',
    params: (
      [
        ['eqLow', 'low'],
        ['eqLowMid', 'lowMid'],
        ['eqMid', 'mid'],
        ['eqHighMid', 'highMid'],
        ['eqHigh', 'high'],
      ] as const
    ).map(([key, field]) => p(key, field, -12, 12, 0.5, 0)),
  },
  { id: 'reverse', op: 'reverse', params: [] },
  {
    id: 'compressor',
    op: 'compressor',
    params: [
      p('thresholdDb', 'thresholdDb', -60, 0, 1, -18),
      p('ratio', 'ratio', 1, 20, 0.5, 4),
      p('attackMs', 'attackMs', 0.1, 200, 1, 10, 'ms'),
      p('releaseMs', 'releaseMs', 10, 2000, 10, 150, 'ms'),
      p('makeupDb', 'makeupDb', 0, 24, 0.5, 0),
    ],
  },
  {
    id: 'limiter',
    op: 'limiter',
    params: [
      p('inputGainDb', 'gainDb', 0, 24, 0.5, 0),
      p('ceilingDb', 'ceilingDb', -24, 0, 0.1, -1),
      p('releaseMs', 'releaseMs', 1, 1000, 5, 50, 'ms'),
    ],
  },
  {
    id: 'reverb',
    op: 'reverb',
    params: [
      p('roomSize', 'roomSize', 0, 100, 5, 50, '%'),
      p('damping', 'damping', 0, 100, 5, 50, '%'),
      p('mix', 'mix', 0, 100, 5, 30, '%'),
    ],
  },
  {
    id: 'echo',
    op: 'echo',
    params: [p('delay', 'delay', 0.01, 5, 0.05, 0.5, 's'), p('decay', 'decay', 0, 95, 5, 50, '%')],
  },
  {
    id: 'highPass',
    op: 'highPass',
    params: [p('cutoffHz', 'frequency', 10, 20000, 10, 80), p('slope', 'slope', 12, 48, 12, 24)],
  },
  {
    id: 'lowPass',
    op: 'lowPass',
    params: [p('cutoffHz', 'frequency', 10, 20000, 100, 8000), p('slope', 'slope', 12, 48, 12, 24)],
  },
  {
    id: 'declick',
    op: 'declick',
    params: [
      p('clickThreshold', 'threshold', 3, 50, 1, 10),
      p('maxClickMs', 'maxLength', 0.1, 20, 0.5, 2, 'ms'),
    ],
  },
  { id: 'toMono', op: 'channels', fixed: { mode: 'mono' }, params: [] },
  { id: 'swapChannels', op: 'channels', fixed: { mode: 'swap' }, params: [] },
  {
    id: 'balance',
    op: 'channels',
    fixed: { mode: 'balance' },
    params: [p('balancePercent', 'balance', -100, 100, 5, 0)],
  },
  { id: 'changeSpeed', op: 'speed', params: [p('speed', 'speed', 50, 200, 1, 110, '%')] },
  {
    id: 'envelope',
    op: 'envelope',
    params: [p('startDb', 'startDb', -60, 24, 1, 0), p('endDb', 'endDb', -60, 24, 1, -12)],
  },
]
