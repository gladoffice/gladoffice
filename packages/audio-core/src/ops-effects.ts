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
  reverb: {
    group: 'space',
    note: "Add reverb to the range (an algorithmic room, no recordings): `roomSize` (percent, default 50) sets how long the tail lasts, `damping` (percent, default 50) how fast its highs die away, `mix` (percent, default 30) the reverb's share (100 is the reverb alone). The tail ends with the range: select some silence after the sound to hear it ring out.",
    fields: {
      roomSize: num('percent', 0, 100),
      damping: num('percent', 0, 100),
      mix: num('percent', 0, 100),
    },
    example: '{"op":"reverb","roomSize":70,"mix":25}',
    label: (op) => `reverb ${value(op, 'roomSize', 50)} % room on`,
    load: async () => {
      const { reverb } = await import('./space')
      return (c, rate, op) =>
        reverb(c, rate, {
          roomSize: value(op, 'roomSize', 50) / 100,
          damping: value(op, 'damping', 50) / 100,
          mix: value(op, 'mix', 30) / 100,
        })
    },
  },
  echo: {
    group: 'space',
    note: 'Echo the range: the sound comes back after `delay` seconds (default 0.5), each repeat `decay` percent as loud as the one before (default 50), until the range ends.',
    fields: {
      delay: num('seconds', 0.01, 5),
      decay: num('percent', 0, 95),
    },
    example: '{"op":"echo","delay":0.3,"decay":40}',
    label: (op) => `echo every ${value(op, 'delay', 0.5)} s on`,
    load: async () => {
      const { echo } = await import('./space')
      return (c, rate, op) =>
        echo(c, rate, { delay: value(op, 'delay', 0.5), decay: value(op, 'decay', 50) / 100 })
    },
  },
} satisfies Record<string, LazyEffectSpec>

export type LazyEffectName = keyof typeof LAZY_EFFECTS

export const LAZY_EFFECT_NAMES = Object.keys(LAZY_EFFECTS) as LazyEffectName[]

export const isLazyEffect = (name: string): name is LazyEffectName => name in LAZY_EFFECTS
