// SPDX-License-Identifier: Apache-2.0
/**
 * `.gladmusic` files (docs/spec/music.md, File format): the strict parse gate, the
 * stable serializer and the zod schema the published JSON Schema is generated from.
 */
import { z } from 'zod'
import {
  ARTICULATIONS,
  BASIC_DYNAMICS,
  DURATION_BASES,
  DYNAMICS,
  LYRIC_VERSES,
  ORNAMENTS,
  OTTAVAS,
  ornamentNeeds,
  PRESET_NAMES,
  SCHEMA_VERSION,
  SCHEMA_VERSIONS,
  SCHEMA4_ARTICULATIONS,
  SECTION_GAIN_RANGE,
  TRACK_CLEFS,
  VOICE_NUMBERS,
  barTicks,
  durationTicks,
  eventPitches,
  paramSpecs,
  sectionContexts,
  tupletWritten,
  validDuration,
  voiceEvents,
  type AutoPattern,
  type Bar,
  type Duration,
  type MusicDoc,
  type NoteEvent,
  type PatternOverrides,
  type SchemaVersion,
  type Track,
  type Tuplet,
} from './model'

export const MAX_BARS = 4096
export const MAX_SECTIONS = 64
export const MAX_FORM = 256
export const MAX_TRACKS = 64

const finite = z.number().refine(Number.isFinite, 'must be a finite number')
const midi = z.number().int().min(0).max(127).describe('MIDI pitch, 0 to 127')
const vel = z.number().min(0).max(1).describe('velocity, 0 to 1')

const durationBase = z.union(
  DURATION_BASES.map((b) => z.literal(b)) as [z.ZodLiteral<1>, z.ZodLiteral<2>],
)
export const durationSchema = z.strictObject({
  base: durationBase,
  dots: z.union([z.literal(1), z.literal(2)]).optional(),
})

const timeSigSchema = z.tuple([
  z.number().int().min(1).max(16),
  z.union([z.literal(2), z.literal(4), z.literal(8)]),
])
const bpmSchema = z.number().min(1).max(1000).describe('BPM')
const tupletSchema = z
  .strictObject({
    n: z.number().int().min(2).max(32).describe('notes in the group'),
    m: z.number().int().min(1).max(32).describe('in the time of this many notes'),
    unit: durationBase,
  })
  .refine((t) => t.n !== t.m, 'n and m must differ')
const articulationsSchema = z.array(z.enum(ARTICULATIONS)).min(1).max(6)
export const dynamicSchema = z.enum(DYNAMICS)
export const hairpinSchema = z.enum(['cresc', 'dim', 'end'])
export const pedalSchema = z.enum(['down', 'up', 'change'])
export const graceSchema = z.enum(['acciaccatura', 'appoggiatura'])
const slurNumbers = z
  .array(z.number().int().min(1).max(16).describe('slur index, 1 to 16'))
  .min(1)
  .max(16)
  .refine((list) => new Set(list).size === list.length, 'slur numbers are listed once')
export const slurSchema = z.strictObject({
  start: slurNumbers.optional(),
  end: slurNumbers.optional(),
})
export const hairpinTextSchema = z.strictObject({
  text: z.string().min(1).max(40),
  dashes: z.literal(true).optional(),
})
export const tremoloSchema = z.strictObject({
  marks: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  pair: z.literal(true).optional(),
  unmeasured: z.literal(true).optional(),
})
const writtenAlter = z.union([
  z.literal(-2),
  z.literal(-1),
  z.literal(0),
  z.literal(1),
  z.literal(2),
])
export const ornamentSchema = z.strictObject({
  type: z.enum(ORNAMENTS),
  upper: midi.optional(),
  lower: midi.optional(),
  accUpper: writtenAlter.optional(),
  accLower: writtenAlter.optional(),
  line: z.literal(true).optional(),
})
export const techniqueSchema = z.enum(['pizz', 'arco'])
export const ottavaSchema = z.enum(OTTAVAS)
export const wordsSchema = z.array(z.string().min(1).max(120)).min(1).max(8)
export const rehearsalSchema = z.string().min(1).max(20)
const arpSchema = z.enum(['up', 'down'])
const lyricSchema = z.strictObject({
  text: z.string().min(1).max(40),
  verse: z.number().int().min(1).max(LYRIC_VERSES).optional().describe('1-based verse'),
  syllabic: z.enum(['begin', 'middle', 'end']).optional(),
  extend: z.literal(true).optional(),
})
export const rampSchema = z.strictObject({
  bpm: bpmSchema,
  bars: z.number().int().min(1).max(512).describe('bars'),
})

export const noteEventSchema = z.strictObject({
  pitch: midi.nullable(),
  chord: z.array(midi).min(1).max(15).optional(),
  dur: durationSchema,
  tie: z.union([z.literal(true), z.array(midi).min(1).max(16)]).optional(),
  vel: vel.optional(),
  voice: z.number().int().min(2).max(8).optional().describe('voice, 2 to 8 (absent: 1)'),
  tuplet: tupletSchema.optional(),
  grace: graceSchema.optional(),
  art: articulationsSchema.optional(),
  dyn: dynamicSchema.optional(),
  hairpin: hairpinSchema.optional(),
  pedal: pedalSchema.optional(),
  slur: slurSchema.optional(),
  hairpinText: hairpinTextSchema.optional(),
  trem: tremoloSchema.optional(),
  orn: ornamentSchema.optional(),
  tech: techniqueSchema.optional(),
  ottava: ottavaSchema.optional(),
  words: wordsSchema.optional(),
  rehearsal: rehearsalSchema.optional(),
  arp: arpSchema.optional(),
  chordVel: z.array(vel).min(1).max(15).optional(),
  pedalAt: z
    .array(
      z.strictObject({
        at: z.number().positive().max(3072).describe('ticks into the event, 192 a whole'),
        pedal: pedalSchema,
      }),
    )
    .min(1)
    .max(16)
    .optional(),
  lyric: z.array(lyricSchema).min(1).max(LYRIC_VERSES).optional(),
  blend: z.literal(true).optional(),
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

const barSchema = z.strictObject({
  chords: z
    .array(z.strictObject({ beat: z.number().int().min(1).max(32), symbol: z.string().max(32) }))
    .refine(
      (chords) => new Set(chords.map((c) => c.beat)).size === chords.length,
      'duplicate chord beats are not allowed in a bar',
    )
    .optional(),
  notes: z.record(z.string(), z.array(noteEventSchema).max(256)),
  patterns: overridesSchema.optional(),
  key: z.string().max(20).optional(),
  timeSig: timeSigSchema.optional(),
  partial: z
    .number()
    .int()
    .min(1)
    .max(16 * 192)
    .optional(),
  tempo: bpmSchema.optional(),
  ramp: rampSchema.optional(),
  tempoAt: z
    .array(
      z.strictObject({
        at: z
          .number()
          .int()
          .min(1)
          .max(16 * 192),
        bpm: bpmSchema,
      }),
    )
    .min(1)
    .max(64)
    .optional(),
  repeatStart: z.literal(true).optional(),
  repeatEnd: z.number().int().min(2).max(16).optional(),
  ending: z.array(z.number().int().min(1).max(16)).min(1).max(16).optional(),
  segno: z.literal(true).optional(),
  jump: z.enum(['dc', 'ds']).optional(),
  fine: z.literal(true).optional(),
  toCoda: z.literal(true).optional(),
  coda: z.literal(true).optional(),
})

const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'must be 1-40 letters, digits, "-" or "_"')

const sectionSchema = z.strictObject({
  id,
  name: z.string().max(80),
  bars: z.array(barSchema).min(1).max(MAX_BARS),
  patterns: overridesSchema.optional(),
  mix: z
    .record(
      z.string(),
      z.strictObject({
        gainDb: z.number().min(SECTION_GAIN_RANGE.min).max(SECTION_GAIN_RANGE.max).optional(),
        mute: z.literal(true).optional(),
      }),
    )
    .optional(),
})

const trackSchema = z.strictObject({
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
  clef: z.enum(TRACK_CLEFS).optional(),
})

const musicDocSchema = z.strictObject({
  format: z.literal('gladmusic'),
  schema: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  meta: z.strictObject({
    title: z.string().max(200),
    composer: z.string().max(200).optional(),
    source: z
      .strictObject({
        url: z.string().min(1).max(2000),
        edition: z.string().max(400).optional(),
        license: z.enum(['CC0', 'public-domain']),
        deviations: z
          .array(
            z.strictObject({
              kind: z.enum(['dropped', 'approximated', 'repaired', 'differs', 'corrected']),
              part: z.string().max(200).optional(),
              measure: z.number().int().min(0).optional(),
              what: z.string().max(400),
              explained: z.string().max(1000).optional(),
            }),
          )
          .max(100_000),
        others: z
          .array(
            z.strictObject({
              url: z.string().min(1).max(2000),
              edition: z.string().max(400).optional(),
              license: z.enum(['CC0', 'public-domain']),
            }),
          )
          .max(16)
          .optional(),
        record: z.string().min(1).max(2000).optional(),
      })
      .optional(),
  }),
  global: z.strictObject({
    bpm: finite,
    key: z.string().max(20),
    timeSig: timeSigSchema,
  }),
  seed: z.number().int().min(0).max(0xffffffff),
  sections: z.array(sectionSchema).min(1).max(MAX_SECTIONS),
  form: z.array(z.string()).min(1).max(MAX_FORM),
  tracks: z.array(trackSchema).min(1).max(MAX_TRACKS),
  master: z.strictObject({
    reverb: z.strictObject({ decay: finite, preDelayMs: finite, damping: finite, wet: finite }),
    driveDb: finite,
    gainDb: finite,
    limiter: z.boolean(),
    compression: finite.optional(),
  }),
})

/** The published JSON Schema of `.gladmusic` (packages/music-core/schema/gladmusic-4.json). */
export function gladmusicJsonSchema(): Record<string, unknown> {
  return {
    $id: `https://gladoffice.com/schema/gladmusic-${SCHEMA_VERSION}.json`,
    title: `GladOffice music score (.gladmusic), schemas 1 to ${SCHEMA_VERSION}`,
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
  if (!SCHEMA_VERSIONS.includes(head.schema as SchemaVersion))
    throw new MusicFileError(
      `unsupported schema version ${JSON.stringify(head.schema)} (this app reads ${SCHEMA_VERSIONS.join(' and ')})`,
      'schema',
    )
  const parsed = musicDocSchema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!
    throw new MusicFileError(issue.message, pathText(issue.path))
  }
  const doc = parsed.data as MusicDoc
  if (doc.schema < 4) {
    const path = schema4Path(doc)
    if (path)
      throw new MusicFileError(`needs schema 4 (the file says "schema": ${doc.schema})`, path)
  }
  if (doc.schema < 3) {
    const path = schema3Path(doc)
    if (path)
      throw new MusicFileError(`needs schema 3 (the file says "schema": ${doc.schema})`, path)
  }
  if (doc.schema === 1) {
    const path = schema2Path(doc)
    if (path) throw new MusicFileError('needs schema 2 (the file says "schema": 1)', path)
  }
  validateReferences(doc)
  return doc
}

const EVENT_V2: (keyof NoteEvent)[] = [
  'chord',
  'voice',
  'tuplet',
  'grace',
  'art',
  'dyn',
  'hairpin',
  'pedal',
]
const BAR_V2: (keyof Bar)[] = [
  'key',
  'timeSig',
  'partial',
  'tempo',
  'ramp',
  'repeatStart',
  'repeatEnd',
  'ending',
  'segno',
  'jump',
  'fine',
  'toCoda',
  'coda',
]

/** The JSON path of the first schema 2 feature the score uses, or undefined. */
export function schema2Path(doc: MusicDoc): string | undefined {
  if (doc.meta.source) return 'meta.source'
  for (const [s, section] of doc.sections.entries())
    for (const [b, bar] of section.bars.entries()) {
      const at = `sections[${s}].bars[${b}]`
      const field = BAR_V2.find((k) => bar[k] !== undefined)
      if (field) return `${at}.${field}`
      for (const [trackId, events] of Object.entries(bar.notes))
        for (const [e, event] of events.entries()) {
          const here = `${at}.notes.${trackId}[${e}]`
          const key = EVENT_V2.find((k) => event[k] !== undefined)
          if (key) return `${here}.${key}`
          if (event.dur.base > 16 || event.dur.dots === 2) return `${here}.dur`
          if (Array.isArray(event.tie)) return `${here}.tie`
        }
    }
  return undefined
}

const EVENT_V3: (keyof NoteEvent)[] = [
  'slur',
  'hairpinText',
  'trem',
  'orn',
  'tech',
  'ottava',
  'words',
  'rehearsal',
]

/** The JSON path of the first schema 3 feature the score uses, or undefined. */
export function schema3Path(doc: MusicDoc): string | undefined {
  const source = doc.meta.source
  if (source?.others) return 'meta.source.others'
  if (source?.record !== undefined) return 'meta.source.record'
  const kind = source?.deviations.findIndex(
    (d) => d.kind === 'repaired' || d.kind === 'differs' || d.kind === 'corrected',
  )
  if (kind !== undefined && kind >= 0) return `meta.source.deviations[${kind}].kind`
  for (const [s, section] of doc.sections.entries())
    for (const [b, bar] of section.bars.entries()) {
      const at = `sections[${s}].bars[${b}]`
      if (bar.tempoAt !== undefined) return `${at}.tempoAt`
      for (const [trackId, events] of Object.entries(bar.notes))
        for (const [e, event] of events.entries()) {
          const here = `${at}.notes.${trackId}[${e}]`
          const key = EVENT_V3.find((k) => event[k] !== undefined)
          if (key) return `${here}.${key}`
          if (event.dyn && !(BASIC_DYNAMICS as readonly string[]).includes(event.dyn))
            return `${here}.dyn`
        }
    }
  return undefined
}

const EVENT_V4: (keyof NoteEvent)[] = ['arp', 'chordVel', 'pedalAt', 'lyric', 'blend']

/** The JSON path of the first schema 4 field or value the score uses, or undefined. */
export function schema4Path(doc: MusicDoc): string | undefined {
  if (doc.master.compression !== undefined) return 'master.compression'
  const clef = doc.tracks.findIndex((t) => t.clef !== undefined)
  if (clef >= 0) return `tracks[${clef}].clef`
  for (const [s, section] of doc.sections.entries()) {
    if (section.mix) return `sections[${s}].mix`
    const contexts = sectionContexts(doc, section)
    for (const [b, bar] of section.bars.entries()) {
      const at = `sections[${s}].bars[${b}]`
      if (bar.partial !== undefined && bar.partial > barTicks(contexts[b]!.timeSig))
        return `${at}.partial`
      if ((bar.tempoAt?.length ?? 0) > 16) return `${at}.tempoAt`
      for (const [trackId, events] of Object.entries(bar.notes))
        for (const [e, event] of events.entries()) {
          const here = `${at}.notes.${trackId}[${e}]`
          const key = EVENT_V4.find((k) => event[k] !== undefined)
          if (key) return `${here}.${key}`
          if ((event.voice ?? 1) > 4) return `${here}.voice`
          if (event.tuplet && (event.tuplet.n > 16 || event.tuplet.m > 16)) return `${here}.tuplet`
          if (event.art?.some((a) => SCHEMA4_ARTICULATIONS.includes(a))) return `${here}.art`
        }
    }
  }
  return undefined
}

/** The lowest schema that holds the score (docs/spec/music.md, File format). */
export const requiredSchema = (doc: MusicDoc): SchemaVersion =>
  schema4Path(doc) ? 4 : schema3Path(doc) ? 3 : schema2Path(doc) ? 2 : 1

/** Tuplet groups close exactly; grace notes are notes, untied and outside a group's count. */
function validateVoice(events: NoteEvent[], at: (index: number) => string): void {
  let group: { first: number; left: number } | null = null
  events.forEach((event, index) => {
    if (event.grace) {
      if (event.pitch === null) throw new MusicFileError('a grace note is not a rest', at(index))
      if (event.tie || event.tuplet)
        throw new MusicFileError('a grace note is not tied and starts no tuplet', at(index))
      return
    }
    if (event.tuplet) {
      if (group)
        throw new MusicFileError(
          'tuplets do not nest: the group before this one has not closed',
          `${at(index)}.tuplet`,
        )
      group = { first: index, left: tupletWritten(event.tuplet as Tuplet) }
    }
    if (group) {
      group.left -= durationTicks(event.dur)
      if (group.left < 0)
        throw new MusicFileError(
          'the tuplet group does not close: its notes run past n × unit',
          `${at(group.first)}.tuplet`,
        )
      if (group.left === 0) group = null
    }
  })
  if (group)
    throw new MusicFileError(
      "the tuplet group does not close before the bar's end",
      `${at((group as { first: number }).first)}.tuplet`,
    )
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
    if (track.kind === 'auto' && track.clef)
      throw new MusicFileError('only a notes track has a clef', `${at}.clef`)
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
    for (const trackId of Object.keys(section.mix ?? {}))
      if (!tracks.has(trackId))
        throw new MusicFileError(`unknown track "${trackId}"`, `${at}.mix.${trackId}`)
    const contexts = sectionContexts(doc, section)
    section.bars.forEach((bar, b) => {
      const barAt = `${at}.bars[${b}]`
      const beats = contexts[b]!.timeSig[0]
      checkOverrides(bar.patterns, barAt)
      const length = bar.partial ?? barTicks(contexts[b]!.timeSig)
      bar.tempoAt?.forEach((change, i) => {
        if (change.at >= length || (i > 0 && change.at <= bar.tempoAt![i - 1]!.at))
          throw new MusicFileError(
            "tempoAt positions increase and lie inside the bar's ticks",
            `${barAt}.tempoAt[${i}]`,
          )
      })
      for (const chord of bar.chords ?? [])
        if (chord.beat > beats)
          throw new MusicFileError(
            `beat ${chord.beat} is past the bar's ${beats} beats`,
            `${barAt}.chords`,
          )
      for (const [trackId, events] of Object.entries(bar.notes)) {
        const track = tracks.get(trackId)
        if (!track || track.kind !== 'notes')
          throw new MusicFileError(`"${trackId}" is not a notes track`, `${barAt}.notes.${trackId}`)
        events.forEach((event, e) => {
          if (!validDuration(event.dur))
            throw new MusicFileError(
              'one dot is allowed on whole to 32nd notes, two dots on whole to 16th',
              `${barAt}.notes.${trackId}[${e}].dur`,
            )
          if (Array.isArray(event.tie) && event.tie.some((p) => !eventPitches(event).includes(p)))
            throw new MusicFileError(
              'a tie lists only pitches of its event',
              `${barAt}.notes.${trackId}[${e}].tie`,
            )
          if (event.chord && event.pitch === null)
            throw new MusicFileError('a rest has no chord', `${barAt}.notes.${trackId}[${e}].chord`)
          const here = `${barAt}.notes.${trackId}[${e}]`
          if (event.chordVel && event.chordVel.length !== (event.chord?.length ?? 0))
            throw new MusicFileError(
              'chordVel has one velocity per chord pitch',
              `${here}.chordVel`,
            )
          event.pedalAt?.forEach((mark, i) => {
            if (i > 0 && mark.at <= event.pedalAt![i - 1]!.at)
              throw new MusicFileError(
                'pedalAt positions increase inside their event',
                `${here}.pedalAt[${i}]`,
              )
          })
          if (event.orn) {
            const needs = ornamentNeeds(event.orn.type)
            if (event.pitch === null)
              throw new MusicFileError('a rest has no ornament', `${here}.orn`)
            if (needs.upper !== (event.orn.upper !== undefined))
              throw new MusicFileError(
                needs.upper
                  ? `a ${event.orn.type} needs its upper auxiliary`
                  : `a ${event.orn.type} has no upper auxiliary`,
                `${here}.orn`,
              )
            if (needs.lower !== (event.orn.lower !== undefined))
              throw new MusicFileError(
                needs.lower
                  ? `a ${event.orn.type} needs its lower auxiliary`
                  : `a ${event.orn.type} has no lower auxiliary`,
                `${here}.orn`,
              )
            if (event.orn.line && event.orn.type !== 'trill')
              throw new MusicFileError('only a trill has a wavy line', `${here}.orn.line`)
          }
          if (event.hairpinText && event.hairpin !== 'cresc' && event.hairpin !== 'dim')
            throw new MusicFileError(
              'hairpinText needs a hairpin "cresc" or "dim" on the same event',
              `${here}.hairpinText`,
            )
          if (event.trem && (event.pitch === null || event.grace))
            throw new MusicFileError('a tremolo needs a note that takes time', `${here}.trem`)
          if (event.lyric) {
            if (event.pitch === null)
              throw new MusicFileError('a rest has no lyric', `${here}.lyric`)
            const verses = event.lyric.map((l) => l.verse ?? 1)
            if (verses.some((v, i) => i > 0 && v <= verses[i - 1]!))
              throw new MusicFileError(
                'a note has one syllable per verse, verses in increasing order',
                `${here}.lyric`,
              )
          }
          if (
            event.blend &&
            (event.pitch === null || event.grace || !event.chord || event.chordVel)
          )
            throw new MusicFileError(
              'only a chord that takes time, without chordVel, can blend',
              `${here}.blend`,
            )
        })
        for (const voice of VOICE_NUMBERS) {
          const indices = events.flatMap((e, i) => ((e.voice ?? 1) === voice ? [i] : []))
          const own = voiceEvents(events, voice)
          own.forEach((event, i) => {
            if (!event.trem?.pair) return
            const next = own.slice(i + 1).find((n) => !n.grace)
            if (!next || next.pitch === null || next.trem?.pair)
              throw new MusicFileError(
                'a two-note tremolo needs a following note in its voice and bar',
                `${barAt}.notes.${trackId}[${indices[i]}].trem`,
              )
          })
          validateVoice(
            voiceEvents(events, voice),
            (i) => `${barAt}.notes.${trackId}[${indices[i]}]`,
          )
        }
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
    ...(e.chord ? { chord: [...e.chord] } : {}),
    dur: dur(e.dur),
    ...(e.tie ? { tie: e.tie === true ? e.tie : [...e.tie] } : {}),
    ...(e.vel !== undefined ? { vel: e.vel } : {}),
    ...(e.voice ? { voice: e.voice } : {}),
    ...(e.tuplet ? { tuplet: { n: e.tuplet.n, m: e.tuplet.m, unit: e.tuplet.unit } } : {}),
    ...(e.grace ? { grace: e.grace } : {}),
    ...(e.art ? { art: [...e.art] } : {}),
    ...(e.dyn ? { dyn: e.dyn } : {}),
    ...(e.hairpin ? { hairpin: e.hairpin } : {}),
    ...(e.pedal ? { pedal: e.pedal } : {}),
    ...(e.slur
      ? {
          slur: {
            ...(e.slur.start ? { start: [...e.slur.start] } : {}),
            ...(e.slur.end ? { end: [...e.slur.end] } : {}),
          },
        }
      : {}),
    ...(e.hairpinText
      ? {
          hairpinText: {
            text: e.hairpinText.text,
            ...(e.hairpinText.dashes ? { dashes: true as const } : {}),
          },
        }
      : {}),
    ...(e.trem
      ? {
          trem: {
            marks: e.trem.marks,
            ...(e.trem.pair ? { pair: true as const } : {}),
            ...(e.trem.unmeasured ? { unmeasured: true as const } : {}),
          },
        }
      : {}),
    ...(e.orn
      ? {
          orn: {
            type: e.orn.type,
            ...(e.orn.upper !== undefined ? { upper: e.orn.upper } : {}),
            ...(e.orn.lower !== undefined ? { lower: e.orn.lower } : {}),
            ...(e.orn.accUpper !== undefined ? { accUpper: e.orn.accUpper } : {}),
            ...(e.orn.accLower !== undefined ? { accLower: e.orn.accLower } : {}),
            ...(e.orn.line ? { line: true as const } : {}),
          },
        }
      : {}),
    ...(e.tech ? { tech: e.tech } : {}),
    ...(e.ottava ? { ottava: e.ottava } : {}),
    ...(e.words ? { words: [...e.words] } : {}),
    ...(e.rehearsal !== undefined ? { rehearsal: e.rehearsal } : {}),
    ...(e.arp ? { arp: e.arp } : {}),
    ...(e.chordVel ? { chordVel: [...e.chordVel] } : {}),
    ...(e.pedalAt ? { pedalAt: e.pedalAt.map((p) => ({ at: p.at, pedal: p.pedal })) } : {}),
    ...(e.lyric
      ? {
          lyric: e.lyric.map((l) => ({
            text: l.text,
            ...(l.verse !== undefined && l.verse !== 1 ? { verse: l.verse } : {}),
            ...(l.syllabic ? { syllabic: l.syllabic } : {}),
            ...(l.extend ? { extend: true as const } : {}),
          })),
        }
      : {}),
    ...(e.blend ? { blend: true as const } : {}),
  })
  // voice by voice, each in its order
  const voiced = (events: NoteEvent[]) =>
    VOICE_NUMBERS.flatMap((v) => voiceEvents(events, v).map(event))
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
    ...(b.key !== undefined ? { key: b.key } : {}),
    ...(b.timeSig ? { timeSig: [b.timeSig[0], b.timeSig[1]] } : {}),
    ...(b.partial !== undefined ? { partial: b.partial } : {}),
    ...(b.tempo !== undefined ? { tempo: b.tempo } : {}),
    ...(b.ramp ? { ramp: { bpm: b.ramp.bpm, bars: b.ramp.bars } } : {}),
    ...(b.tempoAt ? { tempoAt: b.tempoAt.map((t) => ({ at: t.at, bpm: t.bpm })) } : {}),
    ...(b.segno ? { segno: b.segno } : {}),
    ...(b.coda ? { coda: b.coda } : {}),
    ...(b.repeatStart ? { repeatStart: b.repeatStart } : {}),
    ...(b.ending ? { ending: [...b.ending] } : {}),
    ...(b.chords ? { chords: b.chords.map((c) => ({ beat: c.beat, symbol: c.symbol })) } : {}),
    notes: Object.fromEntries(Object.entries(byTracks(b.notes)).map(([k, v]) => [k, voiced(v)])),
    ...overrides(b.patterns),
    ...(b.repeatEnd !== undefined ? { repeatEnd: b.repeatEnd } : {}),
    ...(b.fine ? { fine: b.fine } : {}),
    ...(b.toCoda ? { toCoda: b.toCoda } : {}),
    ...(b.jump ? { jump: b.jump } : {}),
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
    schema: requiredSchema(doc),
    meta: {
      title: doc.meta.title,
      ...(doc.meta.composer !== undefined ? { composer: doc.meta.composer } : {}),
      ...(doc.meta.source
        ? {
            source: {
              url: doc.meta.source.url,
              ...(doc.meta.source.edition !== undefined
                ? { edition: doc.meta.source.edition }
                : {}),
              license: doc.meta.source.license,
              deviations: doc.meta.source.deviations.map((d) => ({
                kind: d.kind,
                ...(d.part !== undefined ? { part: d.part } : {}),
                ...(d.measure !== undefined ? { measure: d.measure } : {}),
                what: d.what,
                ...(d.explained !== undefined ? { explained: d.explained } : {}),
              })),
              ...(doc.meta.source.others
                ? {
                    others: doc.meta.source.others.map((o) => ({
                      url: o.url,
                      ...(o.edition !== undefined ? { edition: o.edition } : {}),
                      license: o.license,
                    })),
                  }
                : {}),
              ...(doc.meta.source.record !== undefined ? { record: doc.meta.source.record } : {}),
            },
          }
        : {}),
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
      ...(s.mix
        ? {
            mix: Object.fromEntries(
              Object.entries(byTracks(s.mix)).map(([k, v]) => [
                k,
                {
                  ...(v.gainDb !== undefined ? { gainDb: v.gainDb } : {}),
                  ...(v.mute ? { mute: v.mute } : {}),
                },
              ]),
            ),
          }
        : {}),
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
      ...(t.clef ? { clef: t.clef } : {}),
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
      ...(doc.master.compression !== undefined ? { compression: doc.master.compression } : {}),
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
