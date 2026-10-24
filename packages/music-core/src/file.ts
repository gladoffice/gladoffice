// SPDX-License-Identifier: Apache-2.0
/**
 * `.gladmusic` files (docs/spec/music.md, File format): the strict parse gate, the
 * stable serializer and the zod schema the published JSON Schema is generated from.
 */
import { z } from 'zod'
import {
  DURATION_BASES,
  PRESET_NAMES,
  SCHEMA_VERSION,
  paramSpecs,
  validDuration,
  type AutoPattern,
  type Bar,
  type Duration,
  type MusicDoc,
  type NoteEvent,
  type PatternOverrides,
  type Track,
} from './model'

export const MAX_BARS = 512
export const MAX_SECTIONS = 64
export const MAX_FORM = 256

const finite = z.number().refine(Number.isFinite, 'must be a finite number')
const midi = z.number().int().min(0).max(127)
const vel = z.number().min(0).max(1)

export const durationSchema = z.strictObject({
  base: z.union(DURATION_BASES.map((b) => z.literal(b)) as [z.ZodLiteral<1>, z.ZodLiteral<2>]),
  dots: z.literal(1).optional(),
})

export const noteEventSchema = z.strictObject({
  pitch: midi.nullable(),
  dur: durationSchema,
  tie: z.literal(true).optional(),
  vel: vel.optional(),
})

export const patternSchema = z.discriminatedUnion('role', [
  z.strictObject({ role: z.literal('pad'), low: midi }),
  z.strictObject({
    role: z.literal('arp'),
    low: midi,
    rootLow: midi,
    order: z.array(z.number().int().min(0).max(15)).min(1).max(64),
    rate: z.union([z.literal(4), z.literal(8), z.literal(16)]),
    velocities: z.array(vel).min(1).max(64),
  }),
  z.strictObject({
    role: z.literal('bass'),
    low: midi,
    hits: z
      .array(
        z.strictObject({
          beat: z.number().min(0).max(32),
          dur: z.number().positive().max(32),
          interval: z.number().int().min(-24).max(24),
        }),
      )
      .max(64),
  }),
  z.strictObject({
    role: z.literal('drums'),
    steps: z.array(vel).min(1).max(128),
    pitch: midi.optional(),
  }),
])

const overridesSchema = z.record(z.string(), patternSchema.nullable())

export const barSchema = z.strictObject({
  chords: z
    .array(z.strictObject({ beat: z.number().int().min(1).max(32), symbol: z.string().max(32) }))
    .refine(
      (chords) => new Set(chords.map((c) => c.beat)).size === chords.length,
      'duplicate chord beats are not allowed in a bar',
    )
    .optional(),
  notes: z.record(z.string(), z.array(noteEventSchema).max(256)),
  patterns: overridesSchema.optional(),
})

const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'must be 1-40 letters, digits, "-" or "_"')

export const sectionSchema = z.strictObject({
  id,
  name: z.string().max(80),
  bars: z.array(barSchema).min(1).max(MAX_BARS),
  patterns: overridesSchema.optional(),
})

export const trackSchema = z.strictObject({
  id,
  name: z.string().max(80),
  kind: z.enum(['notes', 'auto']),
  role: z.enum(['pad', 'arp', 'bass', 'drums']).optional(),
  pattern: patternSchema.optional(),
  instrument: z.strictObject({
    preset: z.enum(PRESET_NAMES as [string, ...string[]]),
    params: z.record(z.string(), finite),
  }),
  mix: z.strictObject({
    gainDb: finite,
    pan: finite,
    reverbSend: finite,
    mute: z.boolean(),
    solo: z.boolean(),
  }),
})

export const musicDocSchema = z.strictObject({
  format: z.literal('gladmusic'),
  schema: z.literal(SCHEMA_VERSION),
  meta: z.strictObject({ title: z.string().max(200), composer: z.string().max(200).optional() }),
  global: z.strictObject({
    bpm: finite,
    key: z.string().max(20),
    timeSig: z.tuple([
      z.number().int().min(1).max(16),
      z.union([z.literal(2), z.literal(4), z.literal(8)]),
    ]),
  }),
  seed: z.number().int().min(0).max(0xffffffff),
  sections: z.array(sectionSchema).min(1).max(MAX_SECTIONS),
  form: z.array(z.string()).min(1).max(MAX_FORM),
  tracks: z.array(trackSchema).min(1).max(32),
  master: z.strictObject({
    reverb: z.strictObject({ decay: finite, preDelayMs: finite, damping: finite, wet: finite }),
    driveDb: finite,
    gainDb: finite,
    limiter: z.boolean(),
  }),
})

/** The published JSON Schema of `.gladmusic` (packages/music-core/schema/gladmusic-1.json). */
export function gladmusicJsonSchema(): Record<string, unknown> {
  return {
    $id: 'https://gladoffice.com/schema/gladmusic-1.json',
    title: 'GladOffice music score (.gladmusic), schema 1',
    ...(z.toJSONSchema(musicDocSchema, { io: 'input' }) as Record<string, unknown>),
  }
}

export class MusicFileError extends Error {
  constructor(
    message: string,
    readonly path: string,
  ) {
    super(path ? `${path}: ${message}` : message)
  }
}

const pathText = (path: readonly PropertyKey[]) =>
  path.reduce<string>(
    (out, key) =>
      typeof key === 'number' ? `${out}[${key}]` : out ? `${out}.${String(key)}` : String(key),
    '',
  )

/** The strict gate: a valid score, or `MusicFileError` with the JSON path. */
export function parseMusicFile(input: Uint8Array | string): MusicDoc {
  const text =
    typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: true }).decode(input)
  let raw: unknown
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    throw new MusicFileError(`not JSON (${(error as Error).message})`, '')
  }
  const head = raw as { format?: unknown; schema?: unknown } | null
  if (!head || typeof head !== 'object' || head.format !== 'gladmusic')
    throw new MusicFileError('not a .gladmusic file ("format" must be "gladmusic")', 'format')
  if (head.schema !== SCHEMA_VERSION)
    throw new MusicFileError(
      `unsupported schema version ${JSON.stringify(head.schema)} (this app reads ${SCHEMA_VERSION})`,
      'schema',
    )
  const parsed = musicDocSchema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!
    throw new MusicFileError(issue.message, pathText(issue.path))
  }
  const doc = parsed.data as MusicDoc
  validateReferences(doc)
  return doc
}

/** What the schema cannot say: ids, references, roles, parameter names, durations. */
export function validateReferences(doc: MusicDoc): void {
  const tracks = new Map<string, MusicDoc['tracks'][number]>()
  doc.tracks.forEach((track, t) => {
    const at = `tracks[${t}]`
    if (tracks.has(track.id))
      throw new MusicFileError(`duplicate track id "${track.id}"`, `${at}.id`)
    tracks.set(track.id, track)
    if (track.kind === 'notes' && (track.role || track.pattern))
      throw new MusicFileError('a notes track has no role or pattern', at)
    if (track.kind === 'auto') {
      if (!track.role || !track.pattern)
        throw new MusicFileError('an auto track needs a role and a pattern', at)
      if (track.pattern.role !== track.role)
        throw new MusicFileError(
          `the pattern is for "${track.pattern.role}", the track is "${track.role}"`,
          `${at}.pattern.role`,
        )
    }
    const specs = paramSpecs(track.instrument.preset)
    for (const name of Object.keys(track.instrument.params))
      if (!(name in specs))
        throw new MusicFileError(
          `"${name}" is not a parameter of ${track.instrument.preset} (${Object.keys(specs).join(', ')})`,
          `${at}.instrument.params.${name}`,
        )
  })
  const checkOverrides = (overrides: Record<string, unknown> | undefined, at: string) => {
    for (const [trackId, pattern] of Object.entries(overrides ?? {})) {
      const track = tracks.get(trackId)
      if (!track || track.kind !== 'auto')
        throw new MusicFileError(`"${trackId}" is not an auto track`, `${at}.patterns.${trackId}`)
      if (pattern && (pattern as { role: string }).role !== track.role)
        throw new MusicFileError(
          `the pattern does not fit the ${track.role} track`,
          `${at}.patterns.${trackId}`,
        )
    }
  }
  const sections = new Set<string>()
  doc.sections.forEach((section, s) => {
    const at = `sections[${s}]`
    if (sections.has(section.id))
      throw new MusicFileError(`duplicate section id "${section.id}"`, `${at}.id`)
    sections.add(section.id)
    checkOverrides(section.patterns, at)
    section.bars.forEach((bar, b) => {
      const barAt = `${at}.bars[${b}]`
      checkOverrides(bar.patterns, barAt)
      for (const chord of bar.chords ?? [])
        if (chord.beat > doc.global.timeSig[0])
          throw new MusicFileError(
            `beat ${chord.beat} is past the bar's ${doc.global.timeSig[0]} beats`,
            `${barAt}.chords`,
          )
      for (const [trackId, events] of Object.entries(bar.notes)) {
        const track = tracks.get(trackId)
        if (!track || track.kind !== 'notes')
          throw new MusicFileError(`"${trackId}" is not a notes track`, `${barAt}.notes.${trackId}`)
        events.forEach((event, e) => {
          if (!validDuration(event.dur))
            throw new MusicFileError(
              'a dot is allowed on whole to eighth notes only',
              `${barAt}.notes.${trackId}[${e}].dur`,
            )
        })
      }
    })
  })
  for (const [index, ref] of doc.form.entries())
    if (!sections.has(ref)) throw new MusicFileError(`unknown section "${ref}"`, `form[${index}]`)
}

// ── serializing ───────────────────────────────────────────────────────

/** A copy with every object's keys in the file's order; records follow the track order. */
function canonical(doc: MusicDoc): MusicDoc {
  const trackOrder = doc.tracks.map((t) => t.id)
  const byTracks = <T>(record: Record<string, T>): Record<string, T> => {
    const keys = Object.keys(record)
    const sorted = [
      ...trackOrder.filter((id) => keys.includes(id)),
      ...keys.filter((k) => !trackOrder.includes(k)),
    ]
    return Object.fromEntries(sorted.map((k) => [k, record[k] as T]))
  }
  const dur = (d: Duration): Duration =>
    d.dots ? { base: d.base, dots: d.dots } : { base: d.base }
  const event = (e: NoteEvent): NoteEvent => ({
    pitch: e.pitch,
    dur: dur(e.dur),
    ...(e.tie ? { tie: e.tie } : {}),
    ...(e.vel !== undefined ? { vel: e.vel } : {}),
  })
  const pattern = (p: AutoPattern | null): AutoPattern | null => {
    if (!p) return null
    switch (p.role) {
      case 'pad':
        return { role: p.role, low: p.low }
      case 'arp':
        return {
          role: p.role,
          low: p.low,
          rootLow: p.rootLow,
          order: [...p.order],
          rate: p.rate,
          velocities: [...p.velocities],
        }
      case 'bass':
        return {
          role: p.role,
          low: p.low,
          hits: p.hits.map((h) => ({ beat: h.beat, dur: h.dur, interval: h.interval })),
        }
      case 'drums':
        return {
          role: p.role,
          steps: [...p.steps],
          ...(p.pitch !== undefined ? { pitch: p.pitch } : {}),
        }
    }
  }
  const overrides = (o: PatternOverrides | undefined) =>
    o
      ? {
          patterns: Object.fromEntries(
            Object.entries(byTracks(o)).map(([k, v]) => [k, pattern(v)]),
          ),
        }
      : {}
  const bar = (b: Bar): Bar => ({
    ...(b.chords ? { chords: b.chords.map((c) => ({ beat: c.beat, symbol: c.symbol })) } : {}),
    notes: Object.fromEntries(Object.entries(byTracks(b.notes)).map(([k, v]) => [k, v.map(event)])),
    ...overrides(b.patterns),
  })
  const params = (t: Track) => {
    const specs = Object.keys(paramSpecs(t.instrument.preset))
    const keys = Object.keys(t.instrument.params)
    return Object.fromEntries(
      [...specs.filter((k) => keys.includes(k)), ...keys.filter((k) => !specs.includes(k))].map(
        (k) => [k, t.instrument.params[k]!],
      ),
    )
  }
  const { reverb } = doc.master
  return {
    format: doc.format,
    schema: doc.schema,
    meta: {
      title: doc.meta.title,
      ...(doc.meta.composer !== undefined ? { composer: doc.meta.composer } : {}),
    },
    global: {
      bpm: doc.global.bpm,
      key: doc.global.key,
      timeSig: [doc.global.timeSig[0], doc.global.timeSig[1]],
    },
    seed: doc.seed,
    sections: doc.sections.map((s) => ({
      id: s.id,
      name: s.name,
      bars: s.bars.map(bar),
      ...overrides(s.patterns),
    })),
    form: [...doc.form],
    tracks: doc.tracks.map((t) => ({
      id: t.id,
      name: t.name,
      kind: t.kind,
      ...(t.role ? { role: t.role } : {}),
      ...(t.pattern ? { pattern: pattern(t.pattern)! } : {}),
      instrument: { preset: t.instrument.preset, params: params(t) },
      mix: {
        gainDb: t.mix.gainDb,
        pan: t.mix.pan,
        reverbSend: t.mix.reverbSend,
        mute: t.mix.mute,
        solo: t.mix.solo,
      },
    })),
    master: {
      reverb: {
        decay: reverb.decay,
        preDelayMs: reverb.preDelayMs,
        damping: reverb.damping,
        wet: reverb.wet,
      },
      driveDb: doc.master.driveDb,
      gainDb: doc.master.gainDb,
      limiter: doc.master.limiter,
    },
  }
}

const entries = (value: Record<string, unknown>) =>
  Object.entries(value).filter(([, v]) => v !== undefined)

/** A number as JSON writes it, with float noise rounded off. */
function num(value: number): string {
  return JSON.stringify(Math.round(value * 1e6) / 1e6)
}

function inline(value: unknown): string {
  if (typeof value === 'number') return num(value)
  if (Array.isArray(value)) return `[${value.map(inline).join(', ')}]`
  if (value && typeof value === 'object')
    return `{${entries(value as Record<string, unknown>)
      .map(([k, v]) => `${JSON.stringify(k)}: ${inline(v)}`)
      .join(', ')}}`
  return JSON.stringify(value)
}

const WIDTH = 96

function pretty(value: unknown, indent: string, prefix: number): string {
  const flat = inline(value)
  if (flat.length + indent.length + prefix <= WIDTH || !value || typeof value !== 'object')
    return flat
  const inner = `${indent}  `
  if (Array.isArray(value))
    return `[\n${value.map((v) => inner + pretty(v, inner, 0)).join(',\n')}\n${indent}]`
  const rows = entries(value as Record<string, unknown>).map(([k, v]) => {
    const key = `${JSON.stringify(k)}: `
    return inner + key + pretty(v, inner, key.length)
  })
  return `{\n${rows.join(',\n')}\n${indent}}`
}

/** The file's text: stable key order, short objects on one line, a final newline. */
export function serializeText(doc: MusicDoc): string {
  return `${pretty(canonical(doc), '', 0)}\n`
}

export function serialize(doc: MusicDoc): Uint8Array {
  return new TextEncoder().encode(serializeText(doc))
}
