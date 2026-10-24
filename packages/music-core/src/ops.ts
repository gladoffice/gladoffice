// SPDX-License-Identifier: Apache-2.0
/**
 * The music op catalog (docs/spec/music.md, Op catalog): the only way to change a score.
 * Shared by the editor's UI, its agent and the phase 2 CLI and MCP server. Pure: no DOM,
 * no Node APIs. A batch is atomic; the first rejected op comes back with its index.
 */
import { z } from 'zod'
import {
  didYouMean,
  OpError,
  signatureOf,
  type JsonSchema,
  type OpCatalogBody,
  type OpFailure,
} from '@gladoffice/platform/op-catalog'
import {
  MAX_BARS,
  MAX_FORM,
  MAX_SECTIONS,
  durationSchema,
  dynamicSchema,
  graceSchema,
  hairpinSchema,
  patternSchema,
  pedalSchema,
  rampSchema,
  slurSchema,
  hairpinTextSchema,
  tremoloSchema,
  ornamentSchema,
  techniqueSchema,
  ottavaSchema,
  wordsSchema,
  rehearsalSchema,
} from './file'
import {
  ornamentNeeds,
  ARTICULATIONS,
  BPM_RANGE,
  DURATION_BASES,
  DEFAULT_COMPRESSION,
  MASTER_RANGES,
  MIX_RANGES,
  PRESET_NAMES,
  REVERB_RANGES,
  TICKS_PER_WHOLE,
  VOICE_NUMBERS,
  barEvents,
  barSteps,
  barTicks,
  clone,
  defaultParams,
  durationFor,
  durationTicks,
  fillTicks,
  paramSpecs,
  rests,
  sectionContexts,
  timeVoice,
  tupletGroupAt,
  tupletTicks,
  tupletWritten,
  validDuration,
  voiceEvents,
  voicesIn,
  type AutoPattern,
  type Bar,
  type BarContext,
  type Duration,
  type InstrumentPreset,
  type MusicDoc,
  type NoteEvent,
  type Section,
  type Track,
  type VoiceNo,
} from './model'
import {
  diatonicStep,
  ornamentNeighbor,
  keyName,
  parseChord,
  parseKey,
  parsePitchName,
  pitchName,
  type KeyInfo,
} from './theory'

// ── schemas ───────────────────────────────────────────────────────────

const sectionRef = z.string().min(1).describe('section id')
const barNo = z.number().int().min(1).describe('1-based bar of the section')
const noteNo = z.number().int().min(1).describe('1-based event of the bar (rests count)')
const trackRef = z.string().min(1).describe('track id (default: the first notes track)')
const pitch = z
  .union([z.number().int().min(0).max(127), z.string().min(2).max(5)])
  .describe('MIDI number or note name such as "F#5"')
const dur = z
  .union([durationSchema, z.string().regex(/^(1|2|4|8|16|32|64)\.{0,2}$/)])
  .describe('{base, dots?} or "4", "8.", "4..", "16", "32", "64" (whole = 1)')
const voiceLiterals = (from: number) =>
  z.union(
    VOICE_NUMBERS.filter((v) => v >= from).map((v) => z.literal(v)) as unknown as [
      z.ZodLiteral<VoiceNo>,
      z.ZodLiteral<VoiceNo>,
    ],
  )
const voiceNo = voiceLiterals(1).describe(
  'voice of the track, 1 to 8 (default 1); note counts the events of this voice',
)
const timeSig = z.tuple([
  z.number().int().min(1).max(16),
  z.union([z.literal(2), z.literal(4), z.literal(8)]),
])
const finite = z.number().refine(Number.isFinite, 'must be a finite number')

const OP_SCHEMAS = {
  set_note: z
    .strictObject({
      op: z.literal('set_note'),
      section: sectionRef,
      bar: barNo,
      note: noteNo,
      track: trackRef.optional(),
      voice: voiceNo.optional(),
      pitch: pitch.nullable().optional().describe('null makes a rest'),
      chord: z
        .array(pitch)
        .max(15)
        .nullable()
        .optional()
        .describe('more pitches struck with it on one stem; null or [] removes'),
      dur: dur.optional(),
      vel: z.number().min(0).max(1).optional(),
      tie: z.boolean().optional(),
    })
    .describe('Change an event: pitch (null = rest), duration (keeps the bar full), velocity, tie'),
  insert_note: z
    .strictObject({
      op: z.literal('insert_note'),
      section: sectionRef,
      bar: barNo,
      note: noteNo.describe('insert before this event'),
      track: trackRef.optional(),
      voice: voiceNo.optional(),
      pitch: pitch.nullable(),
      dur,
    })
    .describe('Insert an event before another; later events move right and the overflow is cut'),
  delete_note: z
    .strictObject({
      op: z.literal('delete_note'),
      section: sectionRef,
      bar: barNo,
      note: noteNo,
      track: trackRef.optional(),
      voice: voiceNo.optional(),
    })
    .describe('Turn a note into a rest of the same length; a grace note is removed'),
  transpose: z
    .strictObject({
      op: z.literal('transpose'),
      section: sectionRef,
      bar: barNo.optional().describe('first bar (default 1)'),
      note: noteNo.optional().describe('first event of the first bar (default 1)'),
      toBar: barNo.optional().describe('last bar (default: bar, or the last bar without bar)'),
      toNote: noteNo.optional().describe('last event of the last bar (default: its last)'),
      track: trackRef.optional(),
      voice: voiceNo.optional().describe('only this voice (default: all)'),
      steps: z.number().int().min(-28).max(28).optional().describe('diatonic steps in the key'),
      semitones: z.number().int().min(-48).max(48).optional(),
    })
    .describe('Move notes by diatonic steps in the key or by semitones (give one of them)'),
  add_tuplet: z
    .strictObject({
      op: z.literal('add_tuplet'),
      section: sectionRef,
      bar: barNo,
      note: noteNo,
      track: trackRef.optional(),
      voice: voiceNo.optional(),
      n: z.number().int().min(2).max(16).optional().describe('notes in the group (default 3)'),
      m: z
        .number()
        .int()
        .min(1)
        .max(16)
        .optional()
        .describe('in the time of (default: the largest power of two below n; 3 for n = 2)'),
    })
    .describe(
      'Split an event into n notes in the time of m: the first keeps the pitch, the others are rests',
    ),
  remove_tuplet: z
    .strictObject({
      op: z.literal('remove_tuplet'),
      section: sectionRef,
      bar: barNo,
      note: noteNo.describe('any event of the group'),
      track: trackRef.optional(),
      voice: voiceNo.optional(),
    })
    .describe("Turn a tuplet group back into plain events of the group's length"),
  insert_grace: z
    .strictObject({
      op: z.literal('insert_grace'),
      section: sectionRef,
      bar: barNo,
      note: noteNo.describe('the grace note goes before this event'),
      track: trackRef.optional(),
      voice: voiceNo.optional(),
      pitch,
      dur: dur.optional().describe('how it is written (default "8")'),
      kind: graceSchema.optional().describe('default acciaccatura'),
    })
    .describe('Insert a grace note, which takes no bar time'),
  delete_voice: z
    .strictObject({
      op: z.literal('delete_voice'),
      section: sectionRef,
      bar: barNo,
      track: trackRef.optional(),
      voice: voiceLiterals(2).optional().describe('default 2'),
    })
    .describe("Remove a voice (2 to 8) of a track's bar"),
  set_expression: z
    .strictObject({
      op: z.literal('set_expression'),
      section: sectionRef,
      bar: barNo,
      note: noteNo,
      track: trackRef.optional(),
      voice: voiceNo.optional(),
      dyn: dynamicSchema
        .nullable()
        .optional()
        .describe(
          'pppp to ffff, or an accent: sf sfz sffz fz rf rfz fp sfp sfpp fzp; null removes',
        ),
      hairpin: hairpinSchema
        .nullable()
        .optional()
        .describe('cresc or dim starts a hairpin here, end stops one; null removes'),
      pedal: pedalSchema
        .nullable()
        .optional()
        .describe('sustain pedal at this event; null removes'),
      art: z
        .array(z.enum(ARTICULATIONS))
        .max(6)
        .optional()
        .describe(
          'staccato, accent, tenuto, fermata, staccatissimo, marcato: replaces the list; [] clears',
        ),
      slur: slurSchema
        .nullable()
        .optional()
        .describe('slur numbers that start and end here, e.g. {"start":[1]}; null removes'),
      hairpinText: hairpinTextSchema
        .nullable()
        .optional()
        .describe(
          'write this event\'s cresc/dim hairpin as words, e.g. {"text":"cresc.","dashes":true}',
        ),
      trem: tremoloSchema
        .nullable()
        .optional()
        .describe(
          'tremolo slashes {marks 1-4, pair? (with the next note), unmeasured?}; null removes',
        ),
      orn: ornamentSchema
        .nullable()
        .optional()
        .describe(
          "trill, turn, delayedTurn, invertedTurn, delayedInvertedTurn, mordent, invertedMordent; upper/lower default to the key's neighbours; null removes",
        ),
      tech: techniqueSchema
        .nullable()
        .optional()
        .describe('pizz or arco from here on; null removes'),
      ottava: ottavaSchema
        .nullable()
        .optional()
        .describe('8va 8vb 15ma 15mb start a drawn octave shift, end stops it; null removes'),
      words: wordsSchema
        .or(z.array(z.string()).max(0))
        .optional()
        .describe('expression text (dolce, espressivo, marcato…): replaces the list; [] clears'),
      rehearsal: rehearsalSchema.nullable().optional().describe('a rehearsal mark; null removes'),
    })
    .describe("An event's dynamic, hairpin, pedal, articulations and other marks"),
  set_chord: z
    .strictObject({
      op: z.literal('set_chord'),
      section: sectionRef,
      bar: barNo,
      beat: z.number().int().min(1).optional().describe('1-based beat (default 1)'),
      symbol: z
        .string()
        .max(32)
        .nullable()
        .describe('a chord symbol such as "Cmaj7/E"; null removes'),
    })
    .describe('Set or remove the chord symbol at a beat'),
  set_bar: z
    .strictObject({
      op: z.literal('set_bar'),
      section: sectionRef,
      bar: barNo,
      key: z.string().min(1).max(20).nullable().optional().describe('key change from this bar'),
      timeSig: timeSig.nullable().optional().describe('time signature change from this bar'),
      partial: z
        .number()
        .int()
        .min(1)
        .nullable()
        .optional()
        .describe('ticks (192 a whole) this bar lasts instead: a pickup bar'),
      tempo: z
        .number()
        .min(BPM_RANGE.min)
        .max(BPM_RANGE.max)
        .nullable()
        .optional()
        .describe('BPM from this bar'),
      tempoAt: z
        .array(
          z.strictObject({
            at: z.number().int().min(1),
            bpm: z.number().min(BPM_RANGE.min).max(BPM_RANGE.max),
          }),
        )
        .nullable()
        .optional()
        .describe('tempo changes inside the bar: ticks from its start (192 a whole) and BPM'),
      ramp: rampSchema
        .nullable()
        .optional()
        .describe('rit. or accel.: reach bpm over this many bars'),
      repeatStart: z.boolean().optional(),
      repeatEnd: z
        .number()
        .int()
        .min(2)
        .max(16)
        .nullable()
        .optional()
        .describe('a repeat ends here; how many times the passage plays'),
      ending: z
        .array(z.number().int().min(1).max(16))
        .min(1)
        .max(16)
        .nullable()
        .optional()
        .describe('volta: the passes that play this bar'),
      segno: z.boolean().optional(),
      jump: z
        .enum(['dc', 'ds'])
        .nullable()
        .optional()
        .describe("D.C. or D.S. at this bar's end, taken once"),
      fine: z.boolean().optional().describe('after the jump, stop after this bar'),
      toCoda: z.boolean().optional().describe('after the jump, go on at the coda bar'),
      coda: z.boolean().optional(),
    })
    .describe(
      'Changes at a bar start (key, time, tempo, ramp) and repeats; null removes a field. Changes hold to the next one in the section',
    ),
  add_bar: z
    .strictObject({
      op: z.literal('add_bar'),
      section: sectionRef,
      at: z.number().int().min(1).optional().describe('insert before this bar (default: append)'),
    })
    .describe('Add an empty bar (rests, no chord)'),
  delete_bar: z
    .strictObject({ op: z.literal('delete_bar'), section: sectionRef, bar: barNo })
    .describe('Delete a bar; a section keeps at least one'),
  duplicate_bar: z
    .strictObject({ op: z.literal('duplicate_bar'), section: sectionRef, bar: barNo })
    .describe('Copy a bar right after itself'),
  add_section: z
    .strictObject({
      op: z.literal('add_section'),
      name: z.string().min(1).max(80),
      id: z
        .string()
        .regex(/^[A-Za-z0-9_-]{1,40}$/)
        .optional(),
      after: sectionRef.optional().describe('place after this section (default: last)'),
      bars: z.number().int().min(1).max(MAX_BARS).optional().describe('empty bars (default 4)'),
      inForm: z.boolean().optional().describe('append to the form (default true)'),
    })
    .describe('Add a section of empty bars'),
  rename_section: z
    .strictObject({
      op: z.literal('rename_section'),
      section: sectionRef,
      name: z.string().min(1).max(80),
    })
    .describe('Rename a section'),
  delete_section: z
    .strictObject({ op: z.literal('delete_section'), section: sectionRef })
    .describe('Delete a section and its places in the form'),
  duplicate_section: z
    .strictObject({
      op: z.literal('duplicate_section'),
      section: sectionRef,
      name: z.string().min(1).max(80).optional().describe("the copy's name (default: the same)"),
      inForm: z.boolean().optional().describe('append the copy to the form (default true)'),
    })
    .describe('Copy a section right after itself, with a new id'),
  set_form: z
    .strictObject({ op: z.literal('set_form'), form: z.array(sectionRef).min(1).max(MAX_FORM) })
    .describe('The play order: section ids, repeats allowed'),
  set_global: z
    .strictObject({
      op: z.literal('set_global'),
      bpm: z.number().min(BPM_RANGE.min).max(BPM_RANGE.max).optional(),
      key: z.string().max(20).optional().describe('"D major", "B minor"'),
      timeSig: timeSig.optional(),
    })
    .describe('Tempo, key or time signature (bars are re-filled to the new length)'),
  set_track_instrument: z
    .strictObject({
      op: z.literal('set_track_instrument'),
      track: z.string().min(1),
      preset: z
        .enum(PRESET_NAMES as [string, ...string[]])
        .optional()
        .describe('starts from its defaults'),
      params: z.record(z.string(), finite).optional(),
    })
    .describe('Instrument preset and its parameters'),
  set_track_mix: z
    .strictObject({
      op: z.literal('set_track_mix'),
      track: z.string().min(1),
      gainDb: z.number().min(MIX_RANGES.gainDb.min).max(MIX_RANGES.gainDb.max).optional(),
      pan: z.number().min(-1).max(1).optional(),
      reverbSend: z.number().min(0).max(1).optional(),
      mute: z.boolean().optional(),
      solo: z.boolean().optional(),
    })
    .describe('Level, pan, reverb send, mute, solo'),
  set_track_pattern: z
    .strictObject({
      op: z.literal('set_track_pattern'),
      track: z.string().min(1),
      pattern: z
        .union([patternSchema, z.null(), z.literal('inherit')])
        .describe('a pattern of the track role; null silences; "inherit" removes an override'),
      section: sectionRef.optional().describe('override for this section'),
      bar: barNo.optional().describe('override for this bar of the section'),
    })
    .describe("An auto track's pattern: its default, or a section or bar override"),
  set_master: z
    .strictObject({
      op: z.literal('set_master'),
      driveDb: z.number().min(MASTER_RANGES.driveDb.min).max(MASTER_RANGES.driveDb.max).optional(),
      gainDb: z.number().min(MASTER_RANGES.gainDb.min).max(MASTER_RANGES.gainDb.max).optional(),
      limiter: z.boolean().optional(),
      compression: z
        .number()
        .min(MASTER_RANGES.compression.min)
        .max(MASTER_RANGES.compression.max)
        .optional()
        .describe('the gentle bus compressor: 0 off, 1 the default, up to 2'),
      reverb: z
        .strictObject({
          decay: z.number().min(REVERB_RANGES.decay.min).max(REVERB_RANGES.decay.max).optional(),
          preDelayMs: z.number().min(0).max(REVERB_RANGES.preDelayMs.max).optional(),
          damping: z.number().min(0).max(1).optional(),
          wet: z.number().min(0).max(REVERB_RANGES.wet.max).optional(),
        })
        .optional(),
    })
    .describe('Master reverb, drive, gain, soft-clip limiter and gentle compression'),
  set_meta: z
    .strictObject({
      op: z.literal('set_meta'),
      title: z.string().max(200).optional(),
      composer: z.string().max(200).optional(),
    })
    .describe('Title and composer'),
} as const

export type MusicOpName = keyof typeof OP_SCHEMAS
export const MUSIC_OP_NAMES = Object.keys(OP_SCHEMAS) as MusicOpName[]
export type MusicOp = { [K in MusicOpName]: z.infer<(typeof OP_SCHEMAS)[K]> }[MusicOpName]

const GROUPS: { name: string; summary: string; ops: MusicOpName[] }[] = [
  {
    name: 'notes',
    summary: 'pitches, durations, rests, transposing, tuplets, grace notes, voices; bars stay full',
    ops: [
      'set_note',
      'insert_note',
      'delete_note',
      'transpose',
      'add_tuplet',
      'remove_tuplet',
      'insert_grace',
      'delete_voice',
    ],
  },
  {
    name: 'expression',
    summary: 'dynamics, hairpins, sustain pedal, articulations',
    ops: ['set_expression'],
  },
  { name: 'harmony', summary: 'chord symbols per beat', ops: ['set_chord'] },
  {
    name: 'structure',
    summary: 'key, time and tempo changes, repeats, bars, sections and the form',
    ops: [
      'set_bar',
      'add_bar',
      'delete_bar',
      'duplicate_bar',
      'add_section',
      'rename_section',
      'delete_section',
      'duplicate_section',
      'set_form',
    ],
  },
  {
    name: 'sound',
    summary: 'instruments, mix, accompaniment patterns, master',
    ops: ['set_track_instrument', 'set_track_mix', 'set_track_pattern', 'set_master'],
  },
  { name: 'song', summary: 'tempo, key, time signature, title', ops: ['set_global', 'set_meta'] },
]

const EXAMPLES: Partial<Record<MusicOpName, string[]>> = {
  set_note: ['{"op":"set_note","section":"a","bar":1,"note":2,"pitch":"F#5","dur":"8"}'],
  transpose: ['{"op":"transpose","section":"b","steps":2}'],
  add_tuplet: ['{"op":"add_tuplet","section":"a","bar":2,"note":1,"n":3}'],
  set_expression: [
    '{"op":"set_expression","section":"a","bar":1,"note":1,"dyn":"p","hairpin":"cresc"}',
  ],
  set_bar: [
    '{"op":"set_bar","section":"b","bar":1,"timeSig":[3,4],"tempo":72}',
    '{"op":"set_bar","section":"a","bar":4,"repeatEnd":2}',
  ],
  set_chord: ['{"op":"set_chord","section":"a","bar":3,"beat":3,"symbol":"Em7"}'],
  set_track_pattern: ['{"op":"set_track_pattern","track":"kick","section":"intro","pattern":null}'],
}

const opSchemaJson = (name: MusicOpName) =>
  z.toJSONSchema(OP_SCHEMAS[name], { io: 'input' }) as JsonSchema

let cached: OpCatalogBody | undefined

/** The music catalog: one entry per op with its JSON schema (the agent's tool schema, the guide). */
export function musicOpCatalogBody(): OpCatalogBody {
  cached ??= {
    // GuideDomain does not list music yet: the CLI domain is phase 2
    domain: 'music' as OpCatalogBody['domain'],
    groups: GROUPS.map((g) => ({ name: g.name, summary: g.summary, ops: [...g.ops] })),
    ops: GROUPS.flatMap((g) =>
      g.ops.map((op) => {
        const schema = opSchemaJson(op)
        return {
          op,
          group: g.name,
          signature: signatureOf(schema),
          note: OP_SCHEMAS[op].description,
          schema,
          ...(EXAMPLES[op] ? { examples: EXAMPLES[op] } : {}),
        }
      }),
    ),
  }
  return cached
}

export const usageOf = (name: MusicOpName) => `Usage: ${name} ${signatureOf(opSchemaJson(name))}`

function parseOp(raw: unknown): MusicOp {
  const name = (raw as { op?: unknown } | null)?.op
  if (typeof name !== 'string' || !(name in OP_SCHEMAS)) {
    const guess = typeof name === 'string' ? didYouMean(name, MUSIC_OP_NAMES) : undefined
    throw new OpError(
      `unknown op "${String(name)}". Supported ops: [${MUSIC_OP_NAMES.join(', ')}]`,
      'unknown_op',
      { supported: [...MUSIC_OP_NAMES], ...(guess ? { did_you_mean: guess } : {}) },
    )
  }
  const parsed = OP_SCHEMAS[name as MusicOpName].safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!
    throw new OpError(`${issue.path.join('.') || name}: ${issue.message}`, 'op_rejected', {
      usage: usageOf(name as MusicOpName),
    })
  }
  return parsed.data as MusicOp
}

// ── helpers ───────────────────────────────────────────────────────────

const rejected = (message: string, op: MusicOpName) =>
  new OpError(message, 'op_rejected', { usage: usageOf(op) })

function findSection(doc: MusicDoc, id: string): Section {
  const section = doc.sections.find((s) => s.id === id)
  if (section) return section
  const ids = doc.sections.map((s) => s.id)
  const guess = didYouMean(id, ids)
  throw new OpError(`unknown section "${id}"`, 'target_not_found', {
    available: ids,
    ...(guess ? { did_you_mean: guess } : {}),
  })
}

function findBar(section: Section, bar: number): Bar {
  if (bar > section.bars.length)
    throw new OpError(`bar ${bar} out of range (1-${section.bars.length})`, 'out_of_range', {
      valid_range: [1, section.bars.length],
    })
  return section.bars[bar - 1]!
}

function findTrack(doc: MusicDoc, id: string | undefined, kind?: Track['kind']): Track {
  const track =
    id === undefined
      ? doc.tracks.find((t) => t.kind === 'notes')
      : doc.tracks.find((t) => t.id === id)
  if (!track) {
    const ids = doc.tracks.map((t) => t.id)
    const guess = id ? didYouMean(id, ids) : undefined
    throw new OpError(
      id ? `unknown track "${id}"` : 'the score has no notes track',
      'target_not_found',
      {
        available: ids,
        ...(guess ? { did_you_mean: guess } : {}),
      },
    )
  }
  if (kind && track.kind !== kind)
    throw new OpError(
      `"${track.id}" is ${track.kind === 'auto' ? 'an auto' : 'a notes'} track`,
      'op_rejected',
    )
  return track
}

/** The bar's context (key, time signature, length) in its section. */
function contextOf(doc: MusicDoc, section: Section, bar: number): BarContext {
  return sectionContexts(doc, section)[bar - 1]!
}

/** One voice of a track's bar, materialized: edit `events`, then `save`. */
interface VoiceList {
  events: NoteEvent[]
  ticks: number
  context: BarContext
  save(events?: NoteEvent[]): void
}

function voiceList(
  doc: MusicDoc,
  section: Section,
  barNo: number,
  track: Track,
  voice: VoiceNo = 1,
): VoiceList {
  const bar = findBar(section, barNo)
  const context = contextOf(doc, section, barNo)
  const all = barEvents(doc, bar, track.id, context.ticks).map((e) => clone(e))
  const byVoice = new Map(VOICE_NUMBERS.map((v) => [v, voiceEvents(all, v)]))
  if (!byVoice.get(voice)!.length) byVoice.set(voice, rests(context.ticks))
  const list: VoiceList = {
    events: byVoice.get(voice)!,
    ticks: context.ticks,
    context,
    save(events = list.events) {
      list.events = events
      byVoice.set(voice, events)
      bar.notes[track.id] = VOICE_NUMBERS.flatMap((v) =>
        byVoice.get(v)!.map((e) => {
          if (v === 1) delete e.voice
          else e.voice = v
          return e
        }),
      )
    },
  }
  return list
}

function checkNote(events: NoteEvent[], note: number): void {
  if (note > events.length)
    throw new OpError(`note ${note} out of range (1-${events.length})`, 'out_of_range', {
      valid_range: [1, events.length],
    })
}

/**
 * A voice's units: a plain event or a whole tuplet group, each with the grace notes
 * before it (`from` to `to`, exclusive); trailing grace notes are a unit of no ticks.
 */
function units(events: NoteEvent[]): { from: number; to: number; ticks: number }[] {
  const out: { from: number; to: number; ticks: number }[] = []
  let from = 0
  for (let i = 0; i < events.length;) {
    const event = events[i]!
    if (event.grace) {
      i++
      continue
    }
    const group = event.tuplet ? tupletGroupAt(events, i) : undefined
    const ticks = group ? tupletTicks(group.tuplet) : durationTicks(event.dur)
    i = group ? group.last + 1 : i + 1
    out.push({ from, to: i, ticks })
    from = i
  }
  if (from < events.length) out.push({ from, to: events.length, ticks: 0 })
  return out
}

/** Ticks from the voice's start to event `index` (tuplet groups count m × unit). */
const start = (events: NoteEvent[], index: number) => timeVoice(events)[index]?.start ?? 0

/**
 * The events of a tuplet group as a plain list in written ticks, edited by `edit`, then
 * put back with the group's marker on its first note (docs/spec/music.md, Bar integrity).
 */
function inGroup(
  events: NoteEvent[],
  index: number,
  withFirst: boolean,
  edit: (slice: NoteEvent[], at: number, length: number) => NoteEvent[],
): boolean {
  const group = tupletGroupAt(events, index)
  if (!group || (index === group.first && !withFirst)) return false
  const slice = events.slice(group.first, group.last + 1)
  delete slice[0]!.tuplet
  const next = edit(slice, index - group.first, tupletWritten(group.tuplet))
  next.find((e) => !e.grace)!.tuplet = { ...group.tuplet }
  events.splice(group.first, group.last - group.first + 1, ...next)
  return true
}

/** Give event `index` a new duration, keeping the bar full (docs/spec/music.md, Bar integrity). */
export function setDuration(
  events: NoteEvent[],
  index: number,
  next: Duration,
  barLength: number,
): void {
  const event = events[index]!
  if (event.grace) {
    event.dur = { ...next }
    return
  }
  if (
    inGroup(events, index, true, (slice, at, length) => {
      setDuration(slice, at, next, length)
      return slice
    })
  )
    return
  const before = durationTicks(event.dur)
  const after = durationTicks(next)
  const at = start(events, index)
  if (at + after > barLength)
    throw new OpError(
      `a ${describeDuration(next)} at this place crosses the bar line (${(barLength - at) / (TICKS_PER_WHOLE / 16)} sixteenths are left)`,
      'op_rejected',
    )
  event.dur = { ...next }
  if (after < before) {
    events.splice(index + 1, 0, ...rests(before - after))
    return
  }
  let need = after - before
  while (need > 0) {
    const unit = units(events).find((u) => u.from > index)
    if (!unit) break
    if (unit.ticks <= need) {
      events.splice(unit.from, unit.to - unit.from)
      need -= unit.ticks
    } else {
      events.splice(unit.from, unit.to - unit.from, ...rests(unit.ticks - need))
      need = 0
    }
  }
}

/**
 * Cut a voice at the bar line: a crossing note keeps the part that fits, a crossing
 * tuplet group becomes rests; a short voice is padded with rests.
 */
export function cutToBar(events: NoteEvent[], barLength: number): NoteEvent[] {
  const out: NoteEvent[] = []
  let at = 0
  for (const unit of units(events)) {
    if (at >= barLength) break
    const part = events.slice(unit.from, unit.to)
    if (at + unit.ticks <= barLength) {
      out.push(...part)
      at += unit.ticks
      continue
    }
    const event = part.find((e) => !e.grace)!
    const [first, ...others] = fillTicks(barLength - at)
    if (event.tuplet) out.push(...rests(barLength - at))
    else {
      const { tie: _tie, ...rest } = event
      out.push(
        ...part.filter((e) => e.grace),
        { ...rest, dur: first! },
        ...others.map((d) => ({ pitch: null, dur: d })),
      )
    }
    at = barLength
  }
  if (at < barLength) out.push(...rests(barLength - at))
  return out
}

/** Insert an event before `index`, cutting at the bar (or the tuplet group's) end. */
function insertEvent(events: NoteEvent[], index: number, event: NoteEvent, length: number) {
  if (
    inGroup(events, index, false, (slice, at, groupLength) => {
      slice.splice(at, 0, event)
      return cutToBar(slice, groupLength)
    })
  )
    return events
  events.splice(index, 0, event)
  return cutToBar(events, length)
}
export function parseDuration(value: Duration | string): Duration {
  if (typeof value !== 'string')
    return value.dots ? { base: value.base, dots: value.dots } : { base: value.base }
  const base = Number(value.replace(/\./g, '')) as Duration['base']
  const dots = value.length - value.replace(/\./g, '').length
  return dots ? { base, dots: dots as 1 | 2 } : { base }
}

function resolvePitch(value: number | string, op: MusicOpName): number {
  if (typeof value === 'number') return value
  const midi = parsePitchName(value)
  if (midi === undefined) throw rejected(`"${value}" is not a note name such as "F#5"`, op)
  return midi
}

const barKey = (context: BarContext): KeyInfo => parseKey(context.key) ?? parseKey('C major')!

export function describeDuration(d: Duration): string {
  const names: Record<number, string> = {
    1: 'whole',
    2: 'half',
    4: 'quarter',
    8: 'eighth',
    16: '16th',
    32: '32nd',
    64: '64th',
  }
  return `${d.dots === 2 ? 'double-dotted ' : d.dots ? 'dotted ' : ''}${names[d.base]}`
}

function checkMidi(value: number, op: MusicOpName): void {
  if (value < 0 || value > 127)
    throw new OpError(`pitch ${value} is outside MIDI 0-127`, 'out_of_range', {
      usage: usageOf(op),
    })
}

function uniqueId(base: string, taken: string[]): string {
  const slug =
    base
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32) || 'section'
  let id = slug
  for (let n = 2; taken.includes(id); n++) id = `${slug}-${n}`
  return id
}

function emptyBar(): Bar {
  return { notes: {} }
}

/** Drum rows cut or padded to a new global time signature. */
function resizeDrums(doc: MusicDoc): void {
  const length = barSteps(doc.global.timeSig)
  const resize = (p: AutoPattern | null | undefined) => {
    if (p?.role === 'drums') p.steps = Array.from({ length }, (_, i) => p.steps[i] ?? 0)
  }
  for (const track of doc.tracks) resize(track.pattern)
  for (const section of doc.sections) {
    for (const p of Object.values(section.patterns ?? {})) resize(p)
    for (const bar of section.bars) for (const p of Object.values(bar.patterns ?? {})) resize(p)
  }
}

/** Every bar's length and time signature, by bar. */
function barSigs(doc: MusicDoc): Map<Bar, BarContext> {
  const out = new Map<Bar, BarContext>()
  for (const section of doc.sections)
    sectionContexts(doc, section).forEach((c, b) => out.set(section.bars[b]!, c))
  return out
}

/**
 * Bars whose length an op changed are re-filled to their new length, voice by voice,
 * and lose chords past their beats (docs/spec/music.md, Bar integrity).
 */
function refillChanged(doc: MusicDoc, before: Map<Bar, BarContext>): void {
  for (const [bar, context] of barSigs(doc)) {
    const old = before.get(bar)
    if (!old || (old.ticks === context.ticks && old.timeSig[0] === context.timeSig[0])) continue
    for (const [trackId, events] of Object.entries(bar.notes))
      bar.notes[trackId] = voicesIn(events).flatMap((v) =>
        cutToBar(voiceEvents(events, v), context.ticks).map((e) => {
          if (v !== 1) e.voice = v
          return e
        }),
      )
    if (bar.chords) {
      bar.chords = bar.chords.filter((c) => c.beat <= context.timeSig[0])
      if (!bar.chords.length) delete bar.chords
    }
  }
}

// ── applying ──────────────────────────────────────────────────────────

function applyOne(doc: MusicDoc, op: MusicOp): string {
  switch (op.op) {
    case 'set_note': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      const { events } = list
      checkNote(events, op.note)
      const event = events[op.note - 1]!
      if (op.pitch !== undefined) {
        if (op.pitch === null) {
          if (event.grace)
            throw rejected('a grace note is not a rest; delete_note removes it', op.op)
          event.pitch = null
          delete event.tie
        } else {
          event.pitch = resolvePitch(op.pitch, op.op)
          checkMidi(event.pitch, op.op)
        }
      }
      if (op.chord !== undefined) {
        const chord = (op.chord ?? []).map((p) => resolvePitch(p, op.op))
        chord.forEach((p) => checkMidi(p, op.op))
        if (chord.length && event.pitch === null) throw rejected('a rest has no chord', op.op)
        if (chord.length) event.chord = [...new Set(chord)].sort((x, y) => x - y)
        else delete event.chord
      }
      if (event.pitch === null) delete event.chord
      if (op.vel !== undefined) event.vel = op.vel
      if (op.tie !== undefined) {
        if (op.tie && event.pitch === null) throw rejected('a rest cannot be tied', op.op)
        if (op.tie && event.grace) throw rejected('a grace note cannot be tied', op.op)
        if (op.tie) event.tie = true
        else delete event.tie
      }
      if (op.dur !== undefined) {
        const next = parseDuration(op.dur)
        if (!validDuration(next))
          throw rejected(
            'one dot is allowed on whole to 32nd notes, two dots on whole to 16th',
            op.op,
          )
        setDuration(events, op.note - 1, next, list.ticks)
      }
      list.save()
      const what = event.pitch === null ? 'rest' : pitchName(event.pitch, barKey(list.context))
      return `${section.name} bar ${op.bar} note ${op.note}: ${what}, ${describeDuration(event.dur)}`
    }
    case 'insert_note': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      checkNote(list.events, op.note)
      const next = parseDuration(op.dur)
      if (!validDuration(next))
        throw rejected(
          'one dot is allowed on whole to 32nd notes, two dots on whole to 16th',
          op.op,
        )
      const value = op.pitch === null ? null : resolvePitch(op.pitch, op.op)
      if (value !== null) checkMidi(value, op.op)
      list.save(insertEvent(list.events, op.note - 1, { pitch: value, dur: next }, list.ticks))
      return `${section.name} bar ${op.bar}: inserted ${value === null ? 'a rest' : pitchName(value, barKey(list.context))} before note ${op.note}`
    }
    case 'delete_note': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      checkNote(list.events, op.note)
      const event = list.events[op.note - 1]!
      if (event.grace) {
        list.events.splice(op.note - 1, 1)
        list.save()
        return `${section.name} bar ${op.bar}: grace note ${op.note} removed`
      }
      event.pitch = null
      delete event.tie
      delete event.vel
      list.save()
      return `${section.name} bar ${op.bar} note ${op.note}: rest`
    }
    case 'transpose': {
      if ((op.steps === undefined) === (op.semitones === undefined))
        throw rejected('give either steps or semitones', op.op)
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const first = op.bar ?? 1
      const last = op.toBar ?? (op.bar === undefined ? section.bars.length : first)
      findBar(section, first)
      findBar(section, last)
      if (last < first) throw rejected(`toBar ${last} is before bar ${first}`, op.op)
      let moved = 0
      for (let b = first; b <= last; b++) {
        const bar = section.bars[b - 1]!
        const written = bar.notes[track.id]
        if (!written) continue
        const voices: VoiceNo[] = op.voice ? [op.voice] : voicesIn(written)
        for (const voice of voices) {
          const list = voiceList(doc, section, b, track, voice)
          const { events } = list
          const key = barKey(list.context)
          const from = b === first && op.note ? op.note : 1
          const to = b === last && op.toNote ? op.toNote : events.length
          if (b === first && op.note) checkNote(events, op.note)
          for (let i = from; i <= Math.min(to, events.length); i++) {
            const event = events[i - 1]!
            if (event.pitch === null) continue
            const move = (p: number) => {
              const q = op.steps !== undefined ? diatonicStep(p, op.steps, key) : p + op.semitones!
              if (q < 0 || q > 127)
                throw new OpError(
                  `bar ${b} note ${i} would move to ${q}, outside MIDI 0-127`,
                  'out_of_range',
                )
              return q
            }
            event.pitch = move(event.pitch)
            if (event.chord) event.chord = event.chord.map(move)
            if (Array.isArray(event.tie)) event.tie = event.tie.map(move)
            if (event.orn?.upper !== undefined) event.orn.upper = move(event.orn.upper)
            if (event.orn?.lower !== undefined) event.orn.lower = move(event.orn.lower)
            moved++
          }
          list.save()
        }
      }
      const by = op.steps !== undefined ? `${op.steps} steps` : `${op.semitones} semitones`
      return `${section.name}: ${moved} notes moved ${by}`
    }
    case 'add_tuplet': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      const { events } = list
      checkNote(events, op.note)
      const index = op.note - 1
      const event = events[index]!
      if (event.grace) throw rejected('a grace note cannot start a tuplet', op.op)
      if (tupletGroupAt(events, index)) throw rejected('the event is in a tuplet already', op.op)
      const n = op.n ?? 3
      const m = op.m ?? (n === 2 ? 3 : 2 ** Math.floor(Math.log2(n - 1)))
      if (n === m) throw rejected('n and m must differ', op.op)
      const unitTicks = durationTicks(event.dur) / m
      const unit = DURATION_BASES.find((base) => TICKS_PER_WHOLE / base === unitTicks)
      if (!unit)
        throw rejected(
          `a ${describeDuration(event.dur)} does not divide into ${m} plain notes`,
          op.op,
        )
      const { tie: _tie, ...first } = event
      events.splice(
        index,
        1,
        { ...first, dur: { base: unit }, tuplet: { n, m, unit } },
        ...Array.from({ length: n - 1 }, () => ({ pitch: null, dur: { base: unit } })),
      )
      list.save()
      return `${section.name} bar ${op.bar} note ${op.note}: ${n} in the time of ${m}`
    }
    case 'remove_tuplet': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      const { events } = list
      checkNote(events, op.note)
      const group = tupletGroupAt(events, op.note - 1)
      if (!group || events[op.note - 1]!.grace)
        throw rejected(`note ${op.note} is not in a tuplet`, op.op)
      const { tuplet: _tuplet, tie: _tie, ...head } = events[group.first]!
      const [first, ...others] = fillTicks(tupletTicks(group.tuplet))
      events.splice(
        group.first,
        group.last - group.first + 1,
        { ...head, dur: first! },
        ...others.map((dur) => ({ pitch: null, dur })),
      )
      list.save()
      return `${section.name} bar ${op.bar}: tuplet removed`
    }
    case 'insert_grace': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      checkNote(list.events, op.note)
      const value = resolvePitch(op.pitch, op.op)
      checkMidi(value, op.op)
      const written = parseDuration(op.dur ?? '8')
      if (!validDuration(written))
        throw rejected(
          'one dot is allowed on whole to 32nd notes, two dots on whole to 16th',
          op.op,
        )
      list.events.splice(op.note - 1, 0, {
        pitch: value,
        dur: written,
        grace: op.kind ?? 'acciaccatura',
      })
      list.save()
      return `${section.name} bar ${op.bar}: ${op.kind ?? 'acciaccatura'} ${pitchName(value, barKey(list.context))} before note ${op.note}`
    }
    case 'delete_voice': {
      const section = findSection(doc, op.section)
      const bar = findBar(section, op.bar)
      const track = findTrack(doc, op.track, 'notes')
      const voice = op.voice ?? 2
      const events = bar.notes[track.id]
      if (!events?.some((e) => e.voice === voice))
        return `${section.name} bar ${op.bar}: no voice ${voice}`
      bar.notes[track.id] = events.filter((e) => e.voice !== voice)
      return `${section.name} bar ${op.bar}: voice ${voice} removed`
    }
    case 'set_expression': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      checkNote(list.events, op.note)
      const event = list.events[op.note - 1]!
      const marks = event as unknown as Record<string, unknown>
      if (op.orn) {
        const needs = ornamentNeeds(op.orn.type)
        if (event.pitch === null) throw rejected('a rest has no ornament', op.op)
        const key = barKey(list.context)
        marks.orn = {
          type: op.orn.type,
          ...(needs.upper
            ? { upper: op.orn.upper ?? ornamentNeighbor(event.pitch, 1, key, op.orn.accUpper) }
            : {}),
          ...(needs.lower
            ? { lower: op.orn.lower ?? ornamentNeighbor(event.pitch, -1, key, op.orn.accLower) }
            : {}),
          ...(op.orn.accUpper !== undefined ? { accUpper: op.orn.accUpper } : {}),
          ...(op.orn.accLower !== undefined ? { accLower: op.orn.accLower } : {}),
          ...(op.orn.line && op.orn.type === 'trill' ? { line: true } : {}),
        }
      } else if (op.orn === null) delete marks.orn
      if (op.words !== undefined) {
        if (op.words.length) marks.words = [...op.words]
        else delete marks.words
      }
      for (const key of [
        'dyn',
        'hairpin',
        'pedal',
        'slur',
        'hairpinText',
        'trem',
        'tech',
        'ottava',
        'rehearsal',
      ] as const) {
        const value = op[key]
        if (value === undefined) continue
        if (value === null) delete marks[key]
        else marks[key] = value
      }
      if (op.art !== undefined) {
        const art = ARTICULATIONS.filter((a) => op.art!.includes(a))
        if (art.length) event.art = art
        else delete event.art
      }
      list.save()
      if (event.hairpinText && event.hairpin !== 'cresc' && event.hairpin !== 'dim')
        throw rejected('hairpinText needs a hairpin "cresc" or "dim" on the event', op.op)
      if (event.trem && (event.pitch === null || event.grace))
        throw rejected('a tremolo needs a note that takes time', op.op)
      const set = (
        [
          'dyn',
          'hairpin',
          'pedal',
          'art',
          'slur',
          'hairpinText',
          'trem',
          'orn',
          'tech',
          'ottava',
          'words',
          'rehearsal',
        ] as const
      ).filter((k) => op[k] !== undefined)
      return `${section.name} bar ${op.bar} note ${op.note}: ${set.join(', ') || 'no change'}`
    }
    case 'set_bar': {
      const section = findSection(doc, op.section)
      const bar = findBar(section, op.bar)
      const fields = bar as unknown as Record<string, unknown>
      const put = (key: keyof Bar, value: unknown) => {
        if (value === undefined) return
        if (value === null || value === false) delete fields[key]
        else fields[key] = value
      }
      if (op.key) {
        const key = parseKey(op.key)
        if (!key)
          throw rejected(`unknown key "${op.key}" (write it as "D major" or "B minor")`, op.op)
        put('key', keyName(key))
      } else put('key', op.key)
      put('timeSig', op.timeSig && [op.timeSig[0], op.timeSig[1]])
      put('tempo', op.tempo)
      put('ramp', op.ramp && { bpm: op.ramp.bpm, bars: op.ramp.bars })
      put('tempoAt', op.tempoAt && op.tempoAt.map((t) => ({ at: t.at, bpm: t.bpm })))
      put('repeatStart', op.repeatStart)
      put('repeatEnd', op.repeatEnd)
      put('ending', op.ending && [...new Set(op.ending)].sort((x, y) => x - y))
      if (op.partial && op.partial > barTicks(contextOf(doc, section, op.bar).timeSig))
        throw rejected("a partial bar is not longer than its time signature's bar", op.op)
      put('partial', op.partial)
      put('segno', op.segno)
      put('jump', op.jump)
      put('fine', op.fine)
      put('toCoda', op.toCoda)
      put('coda', op.coda)
      const set = Object.keys(op).filter((k) => !['op', 'section', 'bar'].includes(k))
      return `${section.name} bar ${op.bar}: ${set.join(', ') || 'no change'}`
    }
    case 'set_chord': {
      const section = findSection(doc, op.section)
      const bar = findBar(section, op.bar)
      const beat = op.beat ?? 1
      const beats = contextOf(doc, section, op.bar).timeSig[0]
      if (beat > beats)
        throw new OpError(`beat ${beat} out of range (1-${beats})`, 'out_of_range', {
          valid_range: [1, beats],
        })
      const chords = (bar.chords ?? []).filter((c) => c.beat !== beat)
      if (op.symbol !== null) {
        const symbol = op.symbol.trim()
        if (!parseChord(symbol))
          throw rejected(
            `unknown chord symbol "${op.symbol}" (write it as a root and a type, such as "D", "F#m", "G/B", "Cmaj7", "Bdim", "Asus4")`,
            op.op,
          )
        chords.push({ beat, symbol })
      }
      chords.sort((a, b) => a.beat - b.beat)
      if (chords.length) bar.chords = chords
      else delete bar.chords
      return `${section.name} bar ${op.bar} beat ${beat}: ${op.symbol ?? 'no chord'}`
    }
    case 'add_bar': {
      const section = findSection(doc, op.section)
      if (section.bars.length >= MAX_BARS)
        throw rejected(`a section keeps at most ${MAX_BARS} bars; delete a bar first`, op.op)
      const at = op.at ?? section.bars.length + 1
      if (at > section.bars.length + 1)
        throw new OpError(`at ${at} out of range (1-${section.bars.length + 1})`, 'out_of_range', {
          valid_range: [1, section.bars.length + 1],
        })
      section.bars.splice(at - 1, 0, emptyBar())
      return `${section.name}: bar ${at} added`
    }
    case 'delete_bar': {
      const section = findSection(doc, op.section)
      findBar(section, op.bar)
      if (section.bars.length === 1) throw rejected('a section keeps at least one bar', op.op)
      section.bars.splice(op.bar - 1, 1)
      return `${section.name}: bar ${op.bar} deleted`
    }
    case 'duplicate_bar': {
      const section = findSection(doc, op.section)
      const bar = findBar(section, op.bar)
      if (section.bars.length >= MAX_BARS)
        throw rejected(`a section keeps at most ${MAX_BARS} bars; delete a bar first`, op.op)
      section.bars.splice(op.bar, 0, clone(bar))
      return `${section.name}: bar ${op.bar} duplicated`
    }
    case 'add_section': {
      if (doc.sections.length >= MAX_SECTIONS)
        throw rejected(
          `a score keeps at most ${MAX_SECTIONS} sections; delete a section first`,
          op.op,
        )
      if (op.inForm !== false && doc.form.length >= MAX_FORM)
        throw rejected(
          `a score keeps at most ${MAX_FORM} form entries; shorten the form or use inForm: false`,
          op.op,
        )
      const taken = doc.sections.map((s) => s.id)
      if (op.id && taken.includes(op.id)) throw rejected(`section id "${op.id}" is taken`, op.op)
      const id = op.id ?? uniqueId(op.name, taken)
      const index = op.after
        ? doc.sections.indexOf(findSection(doc, op.after)) + 1
        : doc.sections.length
      doc.sections.splice(index, 0, {
        id,
        name: op.name,
        bars: Array.from({ length: op.bars ?? 4 }, emptyBar),
      })
      if (op.inForm !== false) doc.form.push(id)
      return `section "${op.name}" (${id}) added`
    }
    case 'rename_section': {
      const section = findSection(doc, op.section)
      section.name = op.name
      return `section ${section.id} renamed "${op.name}"`
    }
    case 'duplicate_section': {
      const section = findSection(doc, op.section)
      if (doc.sections.length >= MAX_SECTIONS)
        throw rejected(
          `a score keeps at most ${MAX_SECTIONS} sections; delete a section first`,
          op.op,
        )
      if (op.inForm !== false && doc.form.length >= MAX_FORM)
        throw rejected(
          `a score keeps at most ${MAX_FORM} form entries; shorten the form or use inForm: false`,
          op.op,
        )
      const id = uniqueId(
        section.id,
        doc.sections.map((s) => s.id),
      )
      const copy = { ...clone(section), id, name: op.name ?? section.name }
      doc.sections.splice(doc.sections.indexOf(section) + 1, 0, copy)
      if (op.inForm !== false) doc.form.push(id)
      return `section "${section.name}" duplicated as ${id}`
    }
    case 'delete_section': {
      const section = findSection(doc, op.section)
      if (doc.sections.length === 1) throw rejected('a score keeps at least one section', op.op)
      const form = doc.form.filter((id) => id !== section.id)
      if (!form.length) throw rejected('the form would be empty; set_form first', op.op)
      doc.sections.splice(doc.sections.indexOf(section), 1)
      doc.form = form
      return `section "${section.name}" deleted`
    }
    case 'set_form': {
      for (const id of op.form) findSection(doc, id)
      doc.form = [...op.form]
      return `form: ${op.form.join(' ')}`
    }
    case 'set_global': {
      const parts: string[] = []
      if (op.bpm !== undefined) {
        doc.global.bpm = op.bpm
        parts.push(`${op.bpm} BPM`)
      }
      if (op.key !== undefined) {
        const key = parseKey(op.key)
        if (!key)
          throw rejected(`unknown key "${op.key}" (write it as "D major" or "B minor")`, op.op)
        doc.global.key = keyName(key)
        parts.push(doc.global.key)
      }
      if (op.timeSig !== undefined) {
        doc.global.timeSig = [op.timeSig[0], op.timeSig[1]]
        resizeDrums(doc)
        parts.push(`${op.timeSig[0]}/${op.timeSig[1]}`)
      }
      return parts.join(', ') || 'no change'
    }
    case 'set_track_instrument': {
      const track = findTrack(doc, op.track)
      if (op.preset !== undefined) {
        track.instrument = {
          preset: op.preset as InstrumentPreset,
          params: defaultParams(op.preset as InstrumentPreset),
        }
      }
      const specs = paramSpecs(track.instrument.preset)
      for (const [name, value] of Object.entries(op.params ?? {})) {
        const spec = specs[name]
        if (!spec) {
          const guess = didYouMean(name, Object.keys(specs))
          throw new OpError(
            `"${name}" is not a parameter of ${track.instrument.preset}`,
            'op_rejected',
            { available: Object.keys(specs), ...(guess ? { did_you_mean: guess } : {}) },
          )
        }
        if (value < spec.min || value > spec.max)
          throw new OpError(`${name} ${value} is outside ${spec.min}-${spec.max}`, 'out_of_range', {
            valid_range: [spec.min, spec.max],
          })
        track.instrument.params[name] = value
      }
      return `${track.name}: ${track.instrument.preset}${op.params ? ` (${Object.keys(op.params).join(', ')})` : ''}`
    }
    case 'set_track_mix': {
      const track = findTrack(doc, op.track)
      const { op: _op, track: _track, ...mix } = op
      Object.assign(track.mix, mix)
      return `${track.name}: mix ${Object.keys(mix).join(', ')}`
    }
    case 'set_track_pattern': {
      const track = findTrack(doc, op.track, 'auto')
      if (op.pattern && op.pattern !== 'inherit') {
        if (op.pattern.role !== track.role)
          throw rejected(
            `"${track.id}" plays ${track.role} patterns, not ${op.pattern.role}`,
            op.op,
          )
        if (op.pattern.role === 'drums' && op.pattern.steps.length !== barSteps(doc.global.timeSig))
          throw rejected(
            `a drum row has one step per 16th: ${barSteps(doc.global.timeSig)} steps`,
            op.op,
          )
      }
      if (op.section === undefined) {
        if (op.bar !== undefined) throw rejected('a bar override needs its section', op.op)
        if (!op.pattern || op.pattern === 'inherit')
          throw rejected('a track default is a pattern; silence a section or bar instead', op.op)
        track.pattern = op.pattern as AutoPattern
        return `${track.name}: pattern`
      }
      const section = findSection(doc, op.section)
      const owner: { patterns?: Record<string, AutoPattern | null> } =
        op.bar === undefined ? section : findBar(section, op.bar)
      if (op.pattern === 'inherit') {
        if (owner.patterns) delete owner.patterns[track.id]
        if (owner.patterns && !Object.keys(owner.patterns).length) delete owner.patterns
      } else {
        owner.patterns = { ...owner.patterns, [track.id]: op.pattern as AutoPattern | null }
      }
      const where = `${section.name}${op.bar !== undefined ? ` bar ${op.bar}` : ''}`
      return `${track.name} in ${where}: ${op.pattern === null ? 'silent' : op.pattern === 'inherit' ? 'inherits' : 'pattern'}`
    }
    case 'set_master': {
      const { op: _op, reverb, ...rest } = op
      Object.assign(doc.master, rest)
      // the default is not stored, so the file stays as it was (schema 4 only when needed)
      if (doc.master.compression === DEFAULT_COMPRESSION) delete doc.master.compression
      if (reverb) Object.assign(doc.master.reverb, reverb)
      return `master: ${[...Object.keys(rest), ...(reverb ? Object.keys(reverb).map((k) => `reverb ${k}`) : [])].join(', ')}`
    }
    case 'set_meta': {
      if (op.title !== undefined) doc.meta.title = op.title
      if (op.composer !== undefined) {
        if (op.composer) doc.meta.composer = op.composer
        else delete doc.meta.composer
      }
      return 'title and composer'
    }
  }
}

export type MusicOpsResult = { doc: MusicDoc; summary: string[] } | { failure: OpFailure }

/** Runs a batch on a copy of `doc`. Atomic: the first rejected op returns its index. */
export function applyMusicOps(doc: MusicDoc, rawOps: unknown[]): MusicOpsResult {
  const copy = clone(doc)
  const summary: string[] = []
  for (let index = 0; index < rawOps.length; index++) {
    const name = String((rawOps[index] as { op?: unknown } | null)?.op ?? '?')
    try {
      const sigs = barSigs(copy)
      summary.push(applyOne(copy, parseOp(rawOps[index])))
      refillChanged(copy, sigs)
    } catch (err) {
      if (!(err instanceof OpError)) throw err
      return { failure: { index, op: name, error: err.message, reason: err.reason, ...err.extra } }
    }
  }
  return { doc: copy, summary }
}

export { durationFor }
