// SPDX-License-Identifier: Apache-2.0
/**
 * `.gladmusic` files (docs/spec/music/format-ops.md, File format): the strict gate over
 * the score `readMusicText` reads, and `serialize`, which writes with `writeMusicText`.
 */
import { z } from 'zod'
import type { VoiceData } from './synth/voice-data'
import {
  LYRIC_VERSION_ID,
  MAX_LYRIC_VERSIONS,
  knownLyricFields,
  lyricVersionsProblem,
  type LyricVersions,
} from './lyric-versions'
import {
  BAR_KEY,
  MusicFileError,
  WRITTEN_PITCH,
  readMusicFileText,
  writeMusicText,
} from './file-text'
import { CURVE_MINOR, FILE_MINOR, FILE_SCHEMA, VOICE_MINOR } from './file-version'
import { clefsProblem } from './clefs'
import { stringsSchema, tabSchema } from './tab-schema'
import { curvesProblem } from './curves'
import { barCurvesSchema } from './curves-schema'
import { keepsXml, needsCurveMinor } from './file-minor'
import { MAX_TRANSPOSE } from './written-key'
import { readMusicMeta } from './file-meta'
import { MAX_LYRIC_TEXT } from './lyrics'
import { sectionMixFields } from './section-mix'
import { MAX_REFERENCE_OFFSET_MS, MAX_REFERENCE_VOLUME, REFERENCE_HASH } from './reference'
import { CATALOG_NAME } from '@gladoffice/platform/catalog-name'
import {
  ARTICULATIONS,
  DURATION_BASES,
  DYNAMICS,
  LYRIC_VERSES,
  ORNAMENTS,
  OTTAVAS,
  ornamentNeeds,
  TRACK_CLEFS,
  VOICE_NUMBERS,
  durationTicks,
  eventPitches,
  loosePair,
  sectionContexts,
  tupletWritten,
  validDuration,
  voiceEvents,
  type Bar,
  type Extensions,
  type InstrumentPreset,
  type MusicDoc,
  type MusicMeta,
  type NoteEvent,
  type Tuplet,
} from './model'

export const MAX_BARS = 4096
export const MAX_SECTIONS = 64
export const MAX_FORM = 256
export const MAX_TRACKS = 64
/** Events one track writes in a bar: a voice of 64ths over the longest bar (16 whole notes). */
export const MAX_EVENTS = 1024
/** Mid-bar tempo changes (`tempoAt`) one bar keeps. */
export const MAX_TEMPO_AT = 64
/** A tuplet's `n` and `m`: Liszt's cadenzas run 63 notes in the time of 16. */
export const MAX_TUPLET = 64

/**
 * What a bar's length and beats cannot hold, as the reader refuses it: a mid-bar tempo out
 * of order or at or past the bar's end, or a chord past its beats. The ops check every bar
 * with it after each op (format-ops.md, File format).
 */
export function barMisfit(
  bar: Bar,
  ticks: number,
  beats: number,
): { tempoAt: number; late: boolean } | { chord: number } | { ramp: number } | null {
  const tempos = bar.tempoAt ?? []
  for (let i = 0; i < tempos.length; i++) {
    const late = tempos[i]!.at >= ticks
    if (late || (i > 0 && tempos[i]!.at <= tempos[i - 1]!.at)) return { tempoAt: i, late }
  }
  if ((bar.ramp?.at ?? 0) >= ticks) return { ramp: bar.ramp!.at! }
  const chord = bar.chords?.find((c) => c.beat > beats)
  return chord ? { chord: chord.beat } : null
}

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
    n: z.number().int().min(2).max(MAX_TUPLET).describe('notes in the group'),
    m: z.number().int().min(1).max(MAX_TUPLET).describe('in the time of this many notes'),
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
/** A kept MusicXML element is data, never markup here (score-model.md, Kept MusicXML elements). */
export const MAX_KEPT_XML = 4000
export const MAX_KEPT_ON_NOTE = 16
export const MAX_KEPT_IN_BAR = 256
const keptXml = z.string().min(1).max(MAX_KEPT_XML)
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
export const lyricSchema = z.strictObject({
  text: z.string().min(1).max(MAX_LYRIC_TEXT),
  version: z.string().regex(LYRIC_VERSION_ID).describe('the lyric version'),
  verse: z.number().int().min(1).max(LYRIC_VERSES).optional().describe('1-based verse'),
  syllabic: z.enum(['begin', 'middle', 'end']).optional(),
  extend: z.literal(true).optional(),
})
export const rampSchema = z.strictObject({
  bpm: bpmSchema,
  bars: z.number().int().min(1).max(512).describe('bars'),
  at: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe('ticks from the bar start (192 a whole) where it starts; none: the bar start'),
})

export const noteEventSchema = z.strictObject({
  pitch: midi.nullable(),
  chord: z.array(midi).min(1).max(15).optional(),
  spelled: z.array(z.string().regex(WRITTEN_PITCH)).min(1).max(16).optional(),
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
  strings: stringsSchema.optional(),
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
  lyric: z
    .array(lyricSchema)
    .min(1)
    .max(LYRIC_VERSES * MAX_LYRIC_VERSIONS)
    .optional(),
  blend: z.literal(true).optional(),
  soundLevel: z
    .number()
    .min(0)
    .max(1.3)
    .optional()
    .describe('a dynamic level heard and not drawn: pp 0.25, p 0.4, mf 0.7, f 0.85, ff 1'),
  extra: z
    .array(z.strictObject({ xml: keptXml, pitch: midi.optional() }))
    .min(1)
    .max(MAX_KEPT_ON_NOTE)
    .optional(),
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
  notes: z.record(
    z.string(),
    z.array(noteEventSchema).max(MAX_EVENTS, 'a track writes at most 1,024 events in a bar'),
  ),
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
    .max(MAX_TEMPO_AT)
    .optional(),
  curves: barCurvesSchema,
  clefs: z.record(z.string(), z.enum(TRACK_CLEFS)).optional(),
  repeatStart: z.literal(true).optional(),
  repeatEnd: z.number().int().min(2).max(16).optional(),
  ending: z.array(z.number().int().min(1).max(16)).min(1).max(16).optional(),
  segno: z.literal(true).optional(),
  jump: z.enum(['dc', 'ds']).optional(),
  fine: z.literal(true).optional(),
  toCoda: z.literal(true).optional(),
  coda: z.literal(true).optional(),
  extra: z
    .array(
      z.strictObject({
        track: z.string(),
        at: z
          .number()
          .int()
          .min(0)
          .max(16 * 192),
        xml: keptXml,
      }),
    )
    .min(1)
    .max(MAX_KEPT_IN_BAR)
    .optional(),
})

/** Any JSON object, kept verbatim and never looked into (format-ops.md, File format). */
const extensionsSchema = z
  .custom<Extensions>(
    (value) => !!value && typeof value === 'object' && !Array.isArray(value),
    'extensions must be a JSON object',
  )
  .optional()

const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'must be 1-40 letters, digits, "-" or "_"')

const sectionSchema = z.strictObject({
  id,
  name: z.string().max(80),
  bars: z.array(barSchema).min(1).max(MAX_BARS),
  patterns: overridesSchema.optional(),
  ...sectionMixFields,
  extensions: extensionsSchema,
})

const trackSchema = z.strictObject({
  id: id.refine(
    (value) => value !== BAR_KEY,
    `"${BAR_KEY}" is the bar string's key, not a track id`,
  ),
  name: z.string().max(80),
  kind: z.enum(['notes', 'auto']),
  role: z.enum(['pad', 'arp', 'bass', 'drums']).optional(),
  pattern: patternSchema.optional(),
  instrument: z.strictObject({
    // a preset this version does not know is kept (docs/format/README.md, Names from a growing list)
    preset: z.string().regex(CATALOG_NAME) as unknown as z.ZodType<InstrumentPreset>,
    params: z.record(z.string(), finite),
    // a kept sound (format-ops.md, Kept instrument sounds): checked by validateVoice below
    engine: z.number().int().min(1).max(1000).optional(),
    voice: (z.unknown() as unknown as z.ZodType<VoiceData>).optional(),
  }),
  mix: z.strictObject({
    gainDb: finite,
    pan: finite,
    reverbSend: finite,
    mute: z.boolean(),
    solo: z.boolean(),
  }),
  clef: z.enum(TRACK_CLEFS).optional(),
  transpose: z
    .number()
    .int()
    .min(-MAX_TRANSPOSE)
    .max(MAX_TRANSPOSE)
    .refine((n) => n !== 0, 'absent means as it sounds')
    .optional(),
  tab: tabSchema.optional(),
  part: z.string().min(1).max(64).optional(),
  extensions: extensionsSchema,
})

export const referenceFields = {
  name: z.string().min(1).max(255),
  hash: z.string().regex(REFERENCE_HASH, 'a SHA-256 in lowercase hex'),
  size: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).describe('the file size in bytes'),
  offsetMs: z
    .number()
    .min(-MAX_REFERENCE_OFFSET_MS)
    .max(MAX_REFERENCE_OFFSET_MS)
    .describe('ms into the recording where bar 1 starts; negative: silence before it'),
  volume: z.number().min(0).max(MAX_REFERENCE_VOLUME).describe('its level, 0 to 2 (1 as recorded)'),
  muted: z.boolean(),
}
const referenceSchema = z.strictObject(referenceFields)

export const musicDocSchema = z.strictObject({
  format: z.literal('gladmusic'),
  schema: z.literal(FILE_SCHEMA),
  synth: z.number().int().min(1).optional(),
  // read and checked before this schema by readMusicMeta (file-meta.ts)
  meta: z.record(z.string(), z.unknown()) as unknown as z.ZodType<MusicMeta>,
  global: z.strictObject({
    bpm: finite,
    key: z.string().max(20),
    timeSig: timeSigSchema,
    fills: z.literal(true).optional(),
  }),
  seed: z.number().int().min(0).max(0xffffffff),
  // 2.1: checked by lyricVersionsProblem in validateReferences (lyric-versions.ts)
  lyrics: (z.record(z.string(), z.unknown()) as unknown as z.ZodType<LyricVersions>).optional(),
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
  reference: referenceSchema.optional(),
  extensions: extensionsSchema,
})

export { MusicFileError }

const pathText = (path: readonly PropertyKey[]) =>
  path.reduce<string>(
    (out, key) =>
      typeof key === 'number' ? `${out}[${key}]` : out ? `${out}.${String(key)}` : String(key),
    '',
  )

/** A file made by a newer GladOffice of the same major version: its version. */
export interface NewerFile {
  schema: number
  minor: number
}

/**
 * Whether the bytes are a `.gladmusic` package (the ZIP local header; docs/format/gladmusic.md,
 * Sampled instruments): `readMusicPackage` (`@gladoffice/music-core/package`, loaded on use)
 * reads it.
 */
export const isMusicPackage = (bytes: Uint8Array) =>
  bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4

/**
 * The strict check of kept voices (synth/voice-check.ts), loaded on use: a score without one,
 * every 2.0 file, never loads it (format-ops.md, File format › Kept instrument sounds).
 */
let voiceCheck: ((doc: MusicDoc) => void) | undefined
/** voice-check.ts registers itself when it is imported. */
export const registerVoiceCheck = (check: (doc: MusicDoc) => void) => void (voiceCheck = check)
/** Loads the check of kept voices; `readMusicFile` needs it for a score that keeps one. */
export const loadVoiceCheck = async (): Promise<void> => void (await import('./synth/voice-check'))

/** Thrown by `readMusicFile` for a score that keeps a voice before `loadVoiceCheck`. */
export class VoiceCheckNotLoaded extends MusicFileError {
  constructor() {
    super('this song keeps its instrument sounds: await loadVoiceCheck() first', '')
  }
}

const keepsVoices = (doc: MusicDoc) =>
  doc.tracks.some((t) => t.instrument.voice !== undefined || t.instrument.engine !== undefined)

/**
 * `readMusicFile`, loading the check of kept voices first when the score has one: what an
 * editor that opens any file calls.
 */
export async function openMusicFile(
  input: Uint8Array | string,
): Promise<ReturnType<typeof readMusicFile>> {
  try {
    return readMusicFile(input)
  } catch (error) {
    if (!(error instanceof VoiceCheckNotLoaded)) throw error
    await loadVoiceCheck()
    return readMusicFile(input)
  }
}

/**
 * The strict gate: a valid score, or `MusicFileError` with the path in the score model.
 * `newer` is set for a file of a newer minor version, read with what this version does not
 * know ignored: the editor opens it read-only (format-ops.md, File format › Versions).
 * A package is refused here: `readMusicPackage` reads it (format-ops.md, Kept instrument sounds).
 */
export function readMusicFile(input: Uint8Array | string): {
  doc: MusicDoc
  newer: NewerFile | null
} {
  if (typeof input !== 'string' && isMusicPackage(input))
    throw new MusicFileError('a .gladmusic package: read it with readMusicPackage', '')
  const text =
    typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: true }).decode(input)
  const { doc: raw, minor } = readMusicFileText(text)
  const lenient = minor > FILE_MINOR
  // the common metadata and the transcription record (format-ops.md, Song metadata)
  const meta = readMusicMeta(raw.meta, lenient)
  if ('message' in meta) throw new MusicFileError(meta.message, meta.at)
  raw.meta = meta.meta
  for (;;) {
    const parsed = musicDocSchema.safeParse(raw)
    if (parsed.success) {
      const doc = parsed.data as MusicDoc
      // a newer minor's fields inside lyrics are ignored, as everywhere else (Versions)
      if (lenient && doc.lyrics) doc.lyrics = knownLyricFields(doc.lyrics)
      validateReferences(doc)
      // lyric versions are 2.1 (validateReferences checked them)
      for (const field of ['lyrics', 'reference'] as const)
        if (doc[field] !== undefined && minor < VOICE_MINOR)
          throw new MusicFileError(
            `${field} needs "minor": ${VOICE_MINOR} (version 2.${VOICE_MINOR})`,
            field,
          )
      const parted = doc.tracks.findIndex((t) => t.part !== undefined)
      if (minor < VOICE_MINOR && parted >= 0)
        throw new MusicFileError(
          `a track's part needs "minor": ${VOICE_MINOR} (version 2.${VOICE_MINOR})`,
          `tracks[${parted}].part`,
        )
      if (minor < VOICE_MINOR && keepsXml(doc))
        throw new MusicFileError(
          `a kept MusicXML element needs "minor": ${VOICE_MINOR} (version 2.${VOICE_MINOR})`,
          '',
        )
      if (minor < CURVE_MINOR && needsCurveMinor(doc))
        throw new MusicFileError(
          `a volume or pan curve, a clef change, drum fills, tablature, or a track's transpose, needs "minor": ${CURVE_MINOR} (version 2.${CURVE_MINOR})`,
          '',
        )
      if (keepsVoices(doc)) {
        // kept sounds are 2.1: a 2.0 file with them is not one a 2.0 reader would open
        if (minor < VOICE_MINOR)
          throw new MusicFileError(
            `a kept instrument sound needs "minor": ${VOICE_MINOR} (version 2.${VOICE_MINOR})`,
            `tracks[${doc.tracks.findIndex((t) => t.instrument.voice !== undefined || t.instrument.engine !== undefined)}].instrument`,
          )
        if (!voiceCheck) throw new VoiceCheckNotLoaded()
        voiceCheck(doc)
      }
      return { doc, newer: lenient ? { schema: FILE_SCHEMA, minor } : null }
    }
    const issues = parsed.error.issues
    // a newer minor's fields: all dropped at once, then the score is checked again (one check
    // per field made a newer file with a field on each of 32 tracks take 33 checks)
    const unknown = lenient ? issues.filter((i) => i.code === 'unrecognized_keys') : []
    if (unknown.length) {
      for (const issue of unknown) {
        if (issue.code !== 'unrecognized_keys') continue
        const holder = issue.path.reduce<unknown>(
          (value, key) => (value as Record<PropertyKey, unknown>)[key],
          raw,
        ) as Record<string, unknown>
        for (const key of issue.keys) delete holder[key]
      }
      continue
    }
    const issue = issues[0]!
    if (issue.code === 'unrecognized_keys')
      throw new MusicFileError('unknown field', pathText([...issue.path, issue.keys[0]!]))
    throw new MusicFileError(issue.message, pathText(issue.path))
  }
}

/** The strict gate's score (`readMusicFile`), a newer minor version's included. */
export function parseMusicFile(input: Uint8Array | string): MusicDoc {
  return readMusicFile(input).doc
}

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

/**
 * One track's events in a bar (`at` is its path, such as `sections[0].bars[2].notes.melody`):
 * durations, ties, chords, marks and each voice's tuplet groups. `setBarNotes` checks the
 * bars it writes with it.
 */
export function validateBarEvents(
  events: NoteEvent[],
  at: string,
  /** the song's lyric version ids in order (`lyrics.versions`; Lyric versions) */
  versions: readonly string[] = [],
): void {
  const rank = new Map(versions.map((id, i) => [id, i]))
  events.forEach((event, e) => {
    if (!validDuration(event.dur))
      throw new MusicFileError(
        'one dot is allowed on whole to 32nd notes, two dots on whole to 16th',
        `${at}[${e}].dur`,
      )
    if (event.tie && event.pitch === null)
      throw new MusicFileError('a rest is not tied', `${at}[${e}].tie`)
    if (Array.isArray(event.tie) && event.tie.some((p) => !eventPitches(event).includes(p)))
      throw new MusicFileError('a tie lists only pitches of its event', `${at}[${e}].tie`)
    if (event.chord && event.pitch === null)
      throw new MusicFileError('a rest has no chord', `${at}[${e}].chord`)
    const here = `${at}[${e}]`
    if (event.chordVel && event.chordVel.length !== (event.chord?.length ?? 0))
      throw new MusicFileError('chordVel has one velocity per chord pitch', `${here}.chordVel`)
    if (event.strings && event.strings.length !== eventPitches(event).length)
      throw new MusicFileError('strings has one number per pitch', `${here}.strings`)
    event.pedalAt?.forEach((mark, i) => {
      if (i > 0 && mark.at <= event.pedalAt![i - 1]!.at)
        throw new MusicFileError(
          'pedalAt positions increase inside their event',
          `${here}.pedalAt[${i}]`,
        )
    })
    if (event.orn) {
      const needs = ornamentNeeds(event.orn.type)
      if (event.pitch === null) throw new MusicFileError('a rest has no ornament', `${here}.orn`)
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
      if (event.pitch === null) throw new MusicFileError('a rest has no lyric', `${here}.lyric`)
      const unknown = event.lyric.find((l) => !rank.has(l.version))
      if (unknown)
        throw new MusicFileError(
          `lyric version ${JSON.stringify(unknown.version)} is not in lyrics`,
          `${here}.lyric`,
        )
      // one syllable per version and verse: versions in the order of lyrics.versions, verses increasing
      const keys = event.lyric.map((l) => rank.get(l.version)! * 16 + (l.verse ?? 1))
      if (keys.some((k, i) => i > 0 && k <= keys[i - 1]!))
        throw new MusicFileError(
          'a note has one syllable per version and verse, versions in order, verses increasing',
          `${here}.lyric`,
        )
    }
    if (event.blend && (event.pitch === null || event.grace || !event.chord || event.chordVel))
      throw new MusicFileError(
        'only a chord that takes time, without chordVel, can blend',
        `${here}.blend`,
      )
  })
  for (const voice of VOICE_NUMBERS) {
    const indices = events.flatMap((e, i) => ((e.voice ?? 1) === voice ? [i] : []))
    const own = voiceEvents(events, voice)
    own.forEach((_, i) => {
      if (loosePair(own, i))
        throw new MusicFileError(
          'a two-note tremolo needs a following note in its voice and bar',
          `${at}[${indices[i]}].trem`,
        )
    })
    validateVoice(voiceEvents(events, voice), (i) => `${at}[${indices[i]}]`)
  }
}

/** What the schema cannot say: ids, references, roles, durations. */
export function validateReferences(doc: MusicDoc): void {
  if (doc.lyrics !== undefined) {
    const problem = lyricVersionsProblem(doc.lyrics)
    if (problem) throw new MusicFileError(problem.message, `lyrics${problem.at}`)
  }
  const versions = Object.keys(doc.lyrics?.versions ?? {})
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
    if (track.kind === 'auto' && track.transpose)
      throw new MusicFileError('only a notes track has a written key', `${at}.transpose`)
    if (track.kind === 'auto' && track.tab)
      throw new MusicFileError('only a notes track has tablature', `${at}.tab`)
    if (track.kind === 'auto') {
      if (!track.role || !track.pattern)
        throw new MusicFileError('an auto track needs a role and a pattern', at)
      if (track.pattern.role !== track.role)
        throw new MusicFileError(
          `the pattern is for "${track.pattern.role}", the track is "${track.role}"`,
          `${at}.pattern.role`,
        )
    }
    // an unknown preset or parameter name opens, kept as written; check reports it
    // (format-ops.md, File format › Renamed and removed instruments)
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
      const misfit = barMisfit(bar, contexts[b]!.ticks, beats)
      if (misfit && 'tempoAt' in misfit)
        throw new MusicFileError(
          "tempoAt positions increase and lie inside the bar's ticks",
          `${barAt}.tempoAt[${misfit.tempoAt}]`,
        )
      if (misfit && 'ramp' in misfit)
        throw new MusicFileError("ramp.at lies inside the bar's ticks", `${barAt}.ramp.at`)
      if (misfit)
        throw new MusicFileError(
          `beat ${misfit.chord} is past the bar's ${beats} beats`,
          `${barAt}.chords`,
        )
      const curve = curvesProblem(bar, contexts[b]!.ticks, (id) => tracks.has(id))
      if (curve) throw new MusicFileError(curve.message, `${barAt}.curves.${curve.at}`)
      const clef = clefsProblem(bar, (id) => tracks.get(id)?.kind === 'notes')
      if (clef !== undefined)
        throw new MusicFileError(`"${clef}" is not a notes track`, `${barAt}.clefs.${clef}`)
      for (const [trackId, events] of Object.entries(bar.notes)) {
        const track = tracks.get(trackId)
        if (!track || track.kind !== 'notes')
          throw new MusicFileError(`"${trackId}" is not a notes track`, `${barAt}.notes.${trackId}`)
        validateBarEvents(events, `${barAt}.notes.${trackId}`, versions)
      }
      bar.extra?.forEach(({ track }, i) => {
        if (tracks.get(track)?.kind !== 'notes')
          throw new MusicFileError(`"${track}" is not a notes track`, `${barAt}.extra[${i}].track`)
      })
    })
  })
  for (const [index, ref] of doc.form.entries())
    if (!sections.has(ref)) throw new MusicFileError(`unknown section "${ref}"`, `form[${index}]`)
}

// ── serializing ───────────────────────────────────────────────────────

export const serializeText = writeMusicText

export function serialize(doc: MusicDoc): Uint8Array {
  return new TextEncoder().encode(writeMusicText(doc))
}

/**
 * The file's bytes, read back once before they are written anywhere: a score that would
 * not open again throws its `MusicFileError` instead (the editor's Save and the command
 * line's writes; format-ops.md, File format).
 */
export function serializeReadable(doc: MusicDoc): Uint8Array {
  const bytes = serialize(doc)
  readMusicFile(bytes)
  return bytes
}
