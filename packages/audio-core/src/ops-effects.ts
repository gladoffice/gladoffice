// SPDX-License-Identifier: Apache-2.0
/**
 * The catalogue's lazily loaded range effects (docs/spec/audio.md, More effects): each op's
 * schema and note, and its code, imported with the first batch that needs it so the
 * editor's first open carries only these few lines. `./ops` merges them into the catalogue
 * and runs each like its other effects: on the range, its result in the range's place.
 */
import type { JsonSchema } from '@gladoffice/platform/op-catalog'
import type { Channels } from './model'

const num = (description: string, minimum: number, maximum: number): JsonSchema => ({
  type: 'number',
  description,
  minimum,
  maximum,
})

/** the op's fields as given, after the catalogue checked them */
type Fields = Record<string, unknown>
/** the effect on the range's channels at the document's rate; may change its input */
export type RangeEffect = (channels: Channels, rate: number, op: Fields) => Channels

export interface LazyEffectSpec {
  group: string
  note: string
  /** the fields besides track, from and to */
  fields: Record<string, JsonSchema>
  required?: string[]
  example?: string
  /** the summary line's start ("compressed" … "of Voice (t1)") */
  label(op: Fields): string
  load(): Promise<RangeEffect>
}

const value = (op: Fields, key: string, fallback: number) =>
  (op[key] as number | undefined) ?? fallback

export const LAZY_EFFECTS = {
  compressor: {
    group: 'level',
    note: 'Compress the range: above `thresholdDb` (default -18 dBFS) the level rises only 1/`ratio` as fast (default 4); the gain reduction follows in `attackMs` (default 10) and recovers in `releaseMs` (default 150); `makeupDb` (default 0) raises it all after. The channels share one gain.',
    fields: {
      thresholdDb: num('dBFS', -60, 0),
      ratio: num('dB in per dB out', 1, 20),
      attackMs: num('ms', 0.1, 200),
      releaseMs: num('ms', 10, 2000),
      makeupDb: num('dB', 0, 24),
    },
    example: '{"op":"compressor","thresholdDb":-20,"ratio":3,"makeupDb":4}',
    label: (op) =>
      `compressed ${value(op, 'ratio', 4)}:1 above ${value(op, 'thresholdDb', -18)} dBFS on`,
    load: async () => {
      const { compress } = await import('./dynamics')
      return (c, rate, op) =>
        compress(c, rate, {
          thresholdDb: value(op, 'thresholdDb', -18),
          ratio: value(op, 'ratio', 4),
          attackMs: value(op, 'attackMs', 10),
          releaseMs: value(op, 'releaseMs', 150),
          makeupDb: value(op, 'makeupDb', 0),
        })
    },
  },
  limiter: {
    group: 'level',
    note: 'Limit the range: raise it by `gainDb` (default 0), then no sample goes above `ceilingDb` (default -1 dBFS); the gain glides down 5 ms before a peak and comes back in `releaseMs` (default 50).',
    fields: {
      gainDb: num('dB', 0, 24),
      ceilingDb: num('dBFS', -24, 0),
      releaseMs: num('ms', 1, 1000),
    },
    example: '{"op":"limiter","gainDb":6,"ceilingDb":-1}',
    label: (op) => `limited to ${value(op, 'ceilingDb', -1)} dBFS on`,
    load: async () => {
      const { limit } = await import('./dynamics')
      return (c, rate, op) =>
        limit(c, rate, {
          gainDb: value(op, 'gainDb', 0),
          ceilingDb: value(op, 'ceilingDb', -1),
          releaseMs: value(op, 'releaseMs', 50),
        })
    },
  },
} satisfies Record<string, LazyEffectSpec>

export type LazyEffectName = keyof typeof LAZY_EFFECTS

export const LAZY_EFFECT_NAMES = Object.keys(LAZY_EFFECTS) as LazyEffectName[]

export const isLazyEffect = (name: string): name is LazyEffectName => name in LAZY_EFFECTS
