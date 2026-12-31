// SPDX-License-Identifier: Apache-2.0
/**
 * The robot singers' presets (docs/spec/music/singer.md, The voice). What sings them is
 * singer-voice.ts, loaded with the first score that has a singer (sing/on-use.ts).
 */
import type { ParamSpec } from '../../model'
import { singing } from '../../sing/on-use'
import type { Params, Voice, VoiceInput } from './voice'

/** Both singers' parameters; `depth`, `rate` and `delay` are the vibrato's. */
const params = (
  d: Record<'brightness' | 'breath' | 'depth' | 'rate' | 'delay', number>,
): Record<string, ParamSpec> => ({
  tone: { default: 1, min: 0.75, max: 1.4, step: 0.01, unit: '' },
  brightness: { default: d.brightness, min: 0, max: 1, step: 0.01, unit: '' },
  breath: { default: d.breath, min: 0, max: 0.3, step: 0.01, unit: '' },
  glide: { default: 0.05, min: 0, max: 0.3, step: 0.01, unit: 's' },
  vibratoDepth: { default: d.depth, min: 0, max: 60, step: 1, unit: 'cents' },
  vibratoRate: { default: d.rate, min: 2, max: 9, step: 0.1, unit: 'Hz' },
  vibratoDelay: { default: d.delay, min: 0, max: 1, step: 0.01, unit: 's' },
  release: { default: 0.08, min: 0.03, max: 0.6, step: 0.01, unit: 's' },
})

export const SINGERS = {
  singer: {
    group: 'synth',
    author: 'Claude Opus 5.6 medium',
    range: [40, 84],
    sings: true,
    params: params({ brightness: 0.5, breath: 0.03, depth: 14, rate: 5.5, delay: 0.3 }),
    seconds: (p: Params, hold: number) => hold + p.release!,
    render: (input: VoiceInput) => singing().singLow(input),
  },
  singerHigh: {
    group: 'synth',
    author: 'Claude Opus 5.6 medium',
    range: [52, 88],
    sings: true,
    params: params({ brightness: 0.45, breath: 0.06, depth: 22, rate: 5.8, delay: 0.35 }),
    seconds: (p: Params, hold: number) => hold + p.release!,
    render: (input: VoiceInput) => singing().singHigh(input),
  },
} satisfies Record<string, Voice>
