// SPDX-License-Identifier: Apache-2.0
/**
 * The catalogue's lazily loaded range effects (docs/spec/audio.md, More effects): each op's
 * schema and note, and its code, imported with the first batch that needs it so the
 * editor's first open carries only these few lines. `./ops` merges them into the catalogue
 * and runs each like its other effects: on the range, its result in the range's place.
 */
import { OpError, type JsonSchema } from '@gladoffice/platform/op-catalog'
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

const SLOPE: JsonSchema = {
  type: 'integer',
  description: 'dB per octave: 12, 24, 36 or 48 (another rounds to the nearest)',
  minimum: 12,
  maximum: 48,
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
  highPass: {
    group: 'repair',
    note: 'Cut the lows of the range below `frequency` Hz (default 80; rumble, hum, wind), falling `slope` dB per octave (12, 24, 36 or 48; default 24).',
    fields: { frequency: num('Hz', 10, 20000), slope: SLOPE },
    example: '{"op":"highPass","frequency":100}',
    label: (op) => `high-pass at ${value(op, 'frequency', 80)} Hz on`,
    load: async () => {
      const { passFilter } = await import('./filters')
      return (c, rate, op) =>
        passFilter(c, rate, 'high', value(op, 'frequency', 80), value(op, 'slope', 24))
    },
  },
  lowPass: {
    group: 'repair',
    note: 'Cut the highs of the range above `frequency` Hz (default 8000; hiss, harshness), falling `slope` dB per octave (12, 24, 36 or 48; default 24).',
    fields: { frequency: num('Hz', 10, 20000), slope: SLOPE },
    example: '{"op":"lowPass","frequency":5000,"slope":12}',
    label: (op) => `low-pass at ${value(op, 'frequency', 8000)} Hz on`,
    load: async () => {
      const { passFilter } = await import('./filters')
      return (c, rate, op) =>
        passFilter(c, rate, 'low', value(op, 'frequency', 8000), value(op, 'slope', 24))
    },
  },
  declick: {
    group: 'repair',
    note: 'Repair short clicks and pops in the range: a jump `threshold` times (default 10) above the sound around it, lasting at most `maxLength` ms (default 2), is replaced by a smooth curve joining both sides. For the clicks: true sections of audio_read; a longer burst is left alone (cut it with delete).',
    fields: { threshold: num('times the surrounding level', 3, 50), maxLength: num('ms', 0.1, 20) },
    example: '{"op":"declick","from":4.2,"to":6}',
    label: () => 'removed clicks from',
    load: async () => {
      const { declick } = await import('./filters')
      return (c, rate, op) =>
        declick(c, rate, {
          threshold: value(op, 'threshold', 10),
          maxLengthMs: value(op, 'maxLength', 2),
        })
    },
  },
  channels: {
    group: 'channels',
    note: 'Change the channels of the range: `mode` "mono" makes every channel the mean of all (the file keeps its channel count), "swap" swaps left and right, "balance" moves the sound toward one side by `balance` (-100 left only … 100 right only; the other side goes down, 0 changes nothing).',
    fields: {
      mode: { type: 'string', enum: ['mono', 'swap', 'balance'], description: 'what to do' },
      balance: num('percent, for mode balance', -100, 100),
    },
    required: ['mode'],
    example: '{"op":"channels","mode":"balance","balance":-30}',
    label: (op) =>
      op.mode === 'balance' ? `balance ${value(op, 'balance', 0)} % on` : `${String(op.mode)} on`,
    load: async () => {
      const { balance, swapChannels, toMono } = await import('./channels')
      return (c, _rate, op) => {
        if (op.mode === 'mono') return toMono(c)
        if (c.length < 2)
          throw new OpError(
            `mode: ${String(op.mode)} needs two channels; the sound has one`,
            'op_rejected',
          )
        return op.mode === 'swap' ? swapChannels(c) : balance(c, value(op, 'balance', 0) / 100)
      }
    },
  },
  speed: {
    group: 'time',
    note: 'Play the range at `speed` percent (50 to 200; default 100) like a tape or a record: faster is shorter and higher, slower longer and lower. To keep the pitch use tempo.',
    fields: { speed: num('percent', 50, 200) },
    required: ['speed'],
    example: '{"op":"speed","speed":125}',
    label: (op) => `speed ${value(op, 'speed', 100)} % on`,
    load: async () => {
      const { changeSpeed } = await import('./channels')
      return (c, _rate, op) => changeSpeed(c, value(op, 'speed', 100) / 100)
    },
  },
  envelope: {
    group: 'level',
    note: "Shape the volume of the range: a straight line in dB from `startDb` at its start to `endDb` at its end (default 0 each), or, given `points` ({at, db}: seconds from the range's start, dB from -60 to 24, in time order), through each point, holding the first before it and the last after it.",
    fields: {
      startDb: num('dB', -60, 24),
      endDb: num('dB', -60, 24),
      points: {
        type: 'array',
        description: 'points of the envelope, in time order',
        items: {
          type: 'object',
          properties: {
            at: num("seconds from the range's start", 0, 86400),
            db: num('dB', -60, 24),
          },
          required: ['at', 'db'],
        },
      },
    },
    example:
      '{"op":"envelope","from":10,"to":20,"points":[{"at":0,"db":0},{"at":2,"db":-12},{"at":8,"db":-12},{"at":10,"db":0}]}',
    label: (op) =>
      op.points
        ? `envelope of ${(op.points as unknown[]).length} points on`
        : `envelope ${value(op, 'startDb', 0)} to ${value(op, 'endDb', 0)} dB on`,
    load: async () => {
      const { envelope } = await import('./channels')
      return (c, rate, op) => {
        const length = (c[0]?.length ?? 0) / rate
        const points =
          op.points === undefined
            ? [
                { at: 0, db: value(op, 'startDb', 0) },
                { at: length, db: value(op, 'endDb', 0) },
              ]
            : checkedPoints(op.points)
        return envelope(c, rate, points)
      }
    },
  },
} satisfies Record<string, LazyEffectSpec>

/** the envelope's points as given: each {at, db} in range, in time order */
function checkedPoints(raw: unknown): { at: number; db: number }[] {
  const fail = (why: string) => {
    throw new OpError(`points: ${why}`, 'op_rejected')
  }
  if (!Array.isArray(raw) || !raw.length) fail('give at least one {at, db}')
  const points = raw as { at?: unknown; db?: unknown }[]
  points.forEach((p, i) => {
    const ok = (v: unknown, lo: number, hi: number) =>
      typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
    if (!p || typeof p !== 'object' || Object.keys(p).some((k) => k !== 'at' && k !== 'db'))
      fail(`${i}: must be {at, db}`)
    if (!ok(p.at, 0, 86400))
      fail(`${i}.at: seconds from the range's start, 0 or more (got ${JSON.stringify(p.at)})`)
    if (!ok(p.db, -60, 24)) fail(`${i}.db: must be from -60 to 24 (got ${JSON.stringify(p.db)})`)
    if (i && (p.at as number) < (points[i - 1]!.at as number))
      fail(`${i}.at: the points must be in time order`)
  })
  return points as { at: number; db: number }[]
}

export type LazyEffectName = keyof typeof LAZY_EFFECTS

export const LAZY_EFFECT_NAMES = Object.keys(LAZY_EFFECTS) as LazyEffectName[]

export const isLazyEffect = (name: string): name is LazyEffectName => name in LAZY_EFFECTS
