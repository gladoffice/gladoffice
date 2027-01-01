// SPDX-License-Identifier: Apache-2.0
// The op schemas of the music op catalog (../ops.ts): one zod schema per op, in catalog order.
import { z } from 'zod'
import {
  MAX_BARS,
  MAX_FORM,
  MAX_TEMPO_AT,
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
  referenceFields,
  noteEventSchema,
} from '../file'
import {
  ARTICULATIONS,
  BPM_RANGE,
  MASTER_RANGES,
  MIX_RANGES,
  PRESET_NAMES,
  REVERB_RANGES,
  SECTION_GAIN_RANGE,
  VOICE_NUMBERS,
  type VoiceNo,
} from '../model'
import { pasteClipSchema } from '../clipboard'
import { DRUM_PARTS, TRACK_ROLES } from '../tracks'
import { LYRIC_LANG, LYRIC_VERSION_ID, MAX_LYRIC_VERSION_NAME } from '../lyric-versions'
import { ACCOMPANIMENT_STYLE_IDS } from '../styles'
import { setTrackCurveSchema } from './schema-curve'
import * as staff from './schema-staff'

// ── schemas ───────────────────────────────────────────────────────────

const sectionRef = z.string().min(1).describe('section id')
const barNo = z.number().int().min(1).describe('1-based bar of the section')
const noteNo = z.number().int().min(1).describe('1-based event of the bar (rests count)')
const trackRef = z.string().min(1).describe('track id (default: the first notes track)')
// the song's lyric versions (docs/format/gladmusic.md, Lyric versions)
const lyricVersionRef = z
  .string()
  .regex(LYRIC_VERSION_ID, 'a version id is 1 to 24 letters, digits and hyphens')
  .describe("a lyric version id (default: the song's default version), as music_read lists them")
const lyricLang = z
  .string()
  .regex(LYRIC_LANG, 'expected a short BCP-47 language tag')
  .describe('a short BCP-47 language tag: "en", "zh", "de-AT", "zh-Hant"')
const lyricWordsLang = lyricLang.describe(
  "the words' language: the song's version in it, added when it has none (the default if it is the first)",
)
const lyricVersionName = z
  .string()
  .trim()
  .min(1)
  .max(MAX_LYRIC_VERSION_NAME)
  .describe('a label for a version its language alone does not tell apart')
const pitch = z
  .union([z.number().int().min(0).max(127), z.string().min(2).max(5)])
  .describe('MIDI number or note name such as "F#5"; a name you write is how the note is written')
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

const eventAddress = {
  section: sectionRef,
  bar: barNo,
  note: noteNo,
  track: trackRef.optional(),
  voice: voiceNo.optional(),
}
const pitchShift = {
  steps: z.number().int().min(-28).max(28).optional().describe('diatonic steps in the key'),
  semitones: z
    .number()
    .int()
    .min(-48)
    .max(48)
    .optional()
    .describe('semitones, up (positive) or down'),
}
const selectedNote = z.strictObject({
  bar: barNo,
  note: noteNo,
  voice: voiceNo.optional(),
  pitch: pitch.optional().describe('in a chord, edit only this pitch'),
})
const vel = z.number().min(0).max(1).optional().describe('velocity, 0 to 1')
const timedNote = z.strictObject({
  bar: barNo,
  at: z.number().min(0).describe('ticks'),
  pitch,
  ticks: z.number().describe('ticks, at least 3'),
  vel,
})

export const OP_SCHEMAS = {
  importScore: z
    .strictObject({
      op: z.literal('importScore'),
      file: z
        .string()
        .trim()
        .min(1)
        .max(1024)
        .describe('run attachment in the editor or local score path in the CLI'),
    })
    .describe(
      'Replace the score with one MusicXML, MXL, MIDI or ABC file (16 MiB maximum). Send this op alone.',
    ),
  transcribeAudio: z
    .strictObject({
      op: z.literal('transcribeAudio'),
      file: z
        .string()
        .trim()
        .min(1)
        .max(1024)
        .describe(
          'path of a local WAV or FLAC file; in the editor\'s AI panel an audio file attached to the message (also MP3, M4A, Ogg), "attachment:0"',
        ),
      section: sectionRef,
      bar: barNo.describe("1-based bar of the section where the melody's first bar goes"),
      track: trackRef.optional(),
      grid: z
        .union([z.literal(8), z.literal(16)])
        .optional()
        .describe('the shortest written note: 8 (eighths, default) or 16'),
      octave: z
        .number()
        .int()
        .min(-2)
        .max(2)
        .optional()
        .describe('octaves to add, -2 to 2, default 0'),
      toKey: z
        .boolean()
        .optional()
        .describe("transpose from the key it was sung in to the score's key at that bar"),
      asSung: z
        .boolean()
        .optional()
        .describe("keep notes as sung instead of moving them to the key's scale (default false)"),
      bpm: z
        .number()
        .min(20)
        .max(300)
        .optional()
        .describe(
          'quarter notes per minute it was sung at, 20 to 300, default heard from the audio',
        ),
      downbeat: z
        .number()
        .min(0)
        .max(3600)
        .optional()
        .describe(
          "with bpm: seconds into the audio of the first bar's beat 1, 0 to 3600, default: the grid follows the singer",
        ),
    })
    .describe(
      'Write one hummed or sung melody line from an audio file into a notes track from this bar, over what is there (pitch found on the device; WAV or FLAC up to 16 MiB, 3 minutes at most; convert MP3 and other compressed audio first). Send this op alone.',
    ),
  setBarNotes: z
    .strictObject({
      op: z.literal('setBarNotes'),
      section: sectionRef,
      bar: barNo.describe('1-based bar of the section where the text starts (min 1)'),
      track: trackRef.optional(),
      voice: voiceNo
        .optional()
        .describe(
          'write only this voice, 1 to 8, the text without a v2: segment (default: every voice of each bar, as the text writes them)',
        ),
      notes: z
        .string()
        .min(1)
        .max(20000)
        .describe(
          'the bars in the .gladmusic event grammar, exactly as music_read prints them, | between bars: "C5/4;mf;(1 D5/8 E5/8 F5/4. G5/8;1) | D5/16;acciaccatura C5/4 r/2. | E5/8;3:2/8 D5/8 C5/8 B4/4 r/2 v2: G4/1". An event is pitch/duration[~][@velocity] then ;marks: F#5, Bb3, r = rest, C4+E4 = chord; duration 1 (whole) 2 4 8 16 32 64, dots 4. 8..; ~ ties (~E4 only that pitch); marks such as staccato, p, 3:2/8 (a tuplet), acciaccatura, (1 and 1) (a slur), lyric[en]=Twin- (a syllable of lyric version en, which music_read lists); v2: starts voice 2. A short bar is filled with rests; a note keeps the name you give it (F#4 or Gb4)',
        ),
    })
    .describe(
      "Write whole bars in the file's event grammar, as music_read prints them; | starts the next bar",
    ),
  setNote: z
    .strictObject({
      op: z.literal('setNote'),
      ...eventAddress,
      pitch: pitch.nullable().optional().describe('null makes a rest'),
      chord: z
        .array(pitch)
        .max(15)
        .nullable()
        .optional()
        .describe('more pitches struck with it on one stem; null or [] removes'),
      dur: dur.optional(),
      vel,
      tie: z.boolean().optional(),
      blend: z
        .boolean()
        .optional()
        .describe("sound the chord as one voice, as an auto pad's chord does"),
      strings: staff.noteStrings,
    })
    .describe('Change an event: pitch (null = rest), duration (keeps the bar full), velocity, tie'),
  insertNote: z
    .strictObject({
      op: z.literal('insertNote'),
      ...eventAddress,
      note: noteNo.describe('1-based event of the bar to insert before'),
      pitch: pitch.nullable(),
      dur,
    })
    .describe('Insert an event before another; later events move right and the overflow is cut'),
  deleteNote: z
    .strictObject({
      op: z.literal('deleteNote'),
      ...eventAddress,
      pitch: pitch
        .optional()
        .describe('in a chord, remove only this pitch (the last one left becomes a rest)'),
    })
    .describe(
      'Turn a note into a rest of the same length (or remove one pitch of a chord); a grace note is removed',
    ),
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
      ...pitchShift,
    })
    .describe('Move notes by diatonic steps in the key or by semitones (give one of them)'),
  addTuplet: z
    .strictObject({
      op: z.literal('addTuplet'),
      ...eventAddress,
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
  removeTuplet: z
    .strictObject({
      op: z.literal('removeTuplet'),
      ...eventAddress,
      note: noteNo.describe('1-based event of the bar: any event of the group'),
    })
    .describe("Turn a tuplet group back into plain events of the group's length"),
  insertGrace: z
    .strictObject({
      op: z.literal('insertGrace'),
      ...eventAddress,
      note: noteNo.describe('1-based event of the bar the grace note goes before'),
      pitch,
      dur: dur.optional().describe('how it is written (default "8")'),
      kind: graceSchema.optional().describe('default acciaccatura'),
    })
    .describe('Insert a grace note, which takes no bar time'),
  deleteVoice: z
    .strictObject({
      op: z.literal('deleteVoice'),
      section: sectionRef,
      bar: barNo,
      track: trackRef.optional(),
      voice: voiceLiterals(2).optional().describe('default 2'),
    })
    .describe("Remove a voice (2 to 8) of a track's bar"),
  setExpression: z
    .strictObject({
      op: z.literal('setExpression'),
      ...eventAddress,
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
      soundLevel: noteEventSchema.shape.soundLevel
        .nullable()
        .describe('a level heard and not drawn, 0 to 1.3 (p 0.4, f 0.85); null removes'),
    })
    .describe("An event's dynamic, hairpin, pedal, articulations and other marks"),
  setChord: z
    .strictObject({
      op: z.literal('setChord'),
      section: sectionRef,
      bar: barNo,
      beat: z.number().int().min(1).optional().describe('1-based beat (default 1)'),
      symbol: z
        .string()
        .max(32)
        .nullable()
        .describe(
          'a chord symbol such as "Cmaj7/E", or "N.C." (no chord: the accompaniment rests); null removes',
        ),
    })
    .describe('Set or remove the chord symbol at a beat'),
  setBar: z
    .strictObject({
      op: z.literal('setBar'),
      section: sectionRef,
      bar: barNo,
      key: z.string().min(1).max(20).nullable().optional().describe('key change from this bar'),
      timeSig: timeSig.nullable().optional().describe('time signature change from this bar'),
      partial: z
        .number()
        .int()
        .min(3)
        .nullable()
        .optional()
        .describe('ticks (192 a whole) this bar lasts instead, at least a 64th (3): a pickup bar'),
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
            at: z.number().int().min(1).describe('ticks from the bar start (192 a whole)'),
            bpm: z.number().min(BPM_RANGE.min).max(BPM_RANGE.max).describe('BPM'),
          }),
        )
        .max(MAX_TEMPO_AT)
        .nullable()
        .optional()
        .describe(
          'tempo changes inside the bar: ticks from its start (192 a whole) and BPM; [] or null removes them',
        ),
      ramp: rampSchema
        .nullable()
        .optional()
        .describe(
          'rit. or accel.: reach bpm over this many bars; the score prints "rit." or "accel." with a dashed line by itself, so add no words for it',
        ),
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
        .array(z.number().int().min(1).max(16).describe('1-based pass'))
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
  addBar: z
    .strictObject({
      op: z.literal('addBar'),
      section: sectionRef,
      at: z.number().int().min(1).optional().describe('insert before this bar (default: append)'),
    })
    .describe('Add an empty bar (rests, no chord)'),
  deleteBar: z
    .strictObject({ op: z.literal('deleteBar'), section: sectionRef, bar: barNo })
    .describe('Delete a bar; a section keeps at least one'),
  duplicateBar: z
    .strictObject({
      op: z.literal('duplicateBar'),
      section: sectionRef,
      bar: barNo,
      toBar: barNo.optional().describe('copy bars bar…toBar as one block after toBar'),
    })
    .describe('Copy a bar (or a run of bars) right after itself'),
  addSection: z
    .strictObject({
      op: z.literal('addSection'),
      name: z.string().min(1).max(80),
      id: z
        .string()
        .regex(/^[A-Za-z0-9_-]{1,40}$/)
        .optional(),
      after: sectionRef.optional().describe('place after this section (default: last)'),
      bars: z.number().int().min(1).max(MAX_BARS).optional().describe('empty bars (default 4)'),
      inForm: z.boolean().optional().describe('append to the form (default true)'),
      generate: z
        .enum(['intro', 'ending'])
        .optional()
        .describe("played by the band on the song's chords, first or last in the form"),
    })
    .describe('Add a section: empty bars, or an intro or ending (name and id alone)'),
  renameSection: z
    .strictObject({
      op: z.literal('renameSection'),
      section: sectionRef,
      name: z.string().min(1).max(80),
    })
    .describe('Rename a section'),
  deleteSection: z
    .strictObject({ op: z.literal('deleteSection'), section: sectionRef })
    .describe('Delete a section and its places in the form'),
  duplicateSection: z
    .strictObject({
      op: z.literal('duplicateSection'),
      section: sectionRef,
      name: z.string().min(1).max(80).optional().describe("the copy's name (default: the same)"),
      inForm: z.boolean().optional().describe('append the copy to the form (default true)'),
    })
    .describe('Copy a section right after itself, with a new id'),
  setForm: z
    .strictObject({ op: z.literal('setForm'), form: z.array(sectionRef).min(1).max(MAX_FORM) })
    .describe('The play order: section ids, repeats allowed'),
  setGlobal: z
    .strictObject({
      op: z.literal('setGlobal'),
      bpm: z
        .number()
        .min(BPM_RANGE.min)
        .max(BPM_RANGE.max)
        .optional()
        .describe('BPM; every tempo written in bars is scaled by the same ratio'),
      keepTempos: z
        .boolean()
        .optional()
        .describe('true: set the song tempo only, leaving the written bar tempos as they are'),
      key: z.string().max(20).optional().describe('"D major", "B minor"'),
      timeSig: timeSig.optional(),
      fills: z.boolean().optional().describe('auto drums play a fill at each section end'),
    })
    .describe(
      'Tempo, key, time signature or drum fills (bars are re-filled to the new length; written tempos follow the tempo)',
    ),
  setTrackInstrument: z
    .strictObject({
      op: z.literal('setTrackInstrument'),
      track: z.string().min(1),
      preset: z
        .enum(PRESET_NAMES as [string, ...string[]])
        .optional()
        .describe('starts from its defaults'),
      params: z
        .record(
          z.string(),
          finite.describe(
            "the preset's own unit (s, Hz, cents or a factor), at least its min and at most its max (music_read lists the values)",
          ),
        )
        .optional()
        .describe(
          "parameter name to value; out of range is rejected with valid_range. Leave the bell's ratio at 3.5: any other value puts its partials out of tune with the note",
        ),
    })
    .describe('Instrument preset and its parameters'),
  setTrackMix: z
    .strictObject({
      op: z.literal('setTrackMix'),
      track: z.string().min(1),
      gainDb: z
        .number()
        .min(MIX_RANGES.gainDb.min)
        .max(MIX_RANGES.gainDb.max)
        .optional()
        .describe('dB, -60 to 12, default 0'),
      pan: z
        .number()
        .min(MIX_RANGES.pan.min)
        .max(MIX_RANGES.pan.max)
        .optional()
        .describe('stereo position as a fraction, -1 left to 1 right, default 0'),
      reverbSend: z
        .number()
        .min(MIX_RANGES.reverbSend.min)
        .max(MIX_RANGES.reverbSend.max)
        .optional()
        .describe('0-1 fraction sent to the master reverb, default 0'),
      mute: z.boolean().optional(),
      solo: z.boolean().optional(),
    })
    .describe(
      'Level, pan, reverb send, mute, solo of the whole song, in every section; for one section only use setSectionMix',
    ),
  setSectionMix: z
    .strictObject({
      op: z.literal('setSectionMix'),
      section: sectionRef,
      track: z
        .string()
        .min(1)
        .optional()
        .describe('the track; none (cutTails only): every track and the reverb'),
      gainDb: z
        .number()
        .min(SECTION_GAIN_RANGE.min)
        .max(SECTION_GAIN_RANGE.max)
        .optional()
        .describe("added to the track's level in this section; 0 removes it"),
      mute: z.boolean().optional().describe('silent in this section; false removes it'),
      cutTails: z
        .boolean()
        .optional()
        .describe(
          "at the section's start the sound ringing from before stops (5 ms fade): the track's notes, or without track every track's and the reverb tail; false removes it",
        ),
    })
    .describe(
      "A track's level and mute in one section only (mute the drums in the intro); cutTails makes a clean silent gap",
    ),
  setTrackCurve: setTrackCurveSchema,
  setTrackPattern: z
    .strictObject({
      op: z.literal('setTrackPattern'),
      track: z.string().min(1),
      pattern: z
        .union([patternSchema, z.null(), z.literal('inherit')])
        .describe('a pattern of the track role; null silences; "inherit" removes an override'),
      section: sectionRef.optional().describe('override for this section'),
      bar: barNo.optional().describe('override for this bar of the section'),
    })
    .describe("An auto track's pattern: its default, or a section or bar override"),
  setAccompanimentStyle: z
    .strictObject({
      op: z.literal('setAccompanimentStyle'),
      style: z
        .enum(['none', ...ACCOMPANIMENT_STYLE_IDS])
        .describe(
          'none deletes every auto track (any meter); waltz is for 3/4 and 6/4, ballad68 for 6/8, 3/8 and 12/8, fiveFour for 5/4, the rest for 2/4 and 4/4',
        ),
      section: sectionRef
        .optional()
        .describe(
          'this section only: the style as its pattern overrides; none silences the auto tracks there (they stay)',
        ),
    })
    .describe(
      "The band in a style, as the Tracks tab's Accompaniment style: every auto track's default pattern (arpeggio, bass, kick, snare, hat); registers, overrides, instruments and mix stay. none: no accompaniment, the notes tracks and chords stay",
    ),
  setMaster: z
    .strictObject({
      op: z.literal('setMaster'),
      driveDb: z
        .number()
        .min(MASTER_RANGES.driveDb.min)
        .max(MASTER_RANGES.driveDb.max)
        .optional()
        .describe('dB of drive before the soft clip, -24 to 24'),
      gainDb: z
        .number()
        .min(MASTER_RANGES.gainDb.min)
        .max(MASTER_RANGES.gainDb.max)
        .optional()
        .describe('output dB, -60 to 12'),
      limiter: z.boolean().optional(),
      compression: z
        .number()
        .min(MASTER_RANGES.compression.min)
        .max(MASTER_RANGES.compression.max)
        .optional()
        .describe('the gentle bus compressor as a multiple: 0 off, 1 the default, up to 2'),
      reverb: z
        .strictObject({
          decay: z
            .number()
            .min(REVERB_RANGES.decay.min)
            .max(REVERB_RANGES.decay.max)
            .optional()
            .describe('seconds to fade 60 dB, 0.1 to 10'),
          preDelayMs: z
            .number()
            .min(0)
            .max(REVERB_RANGES.preDelayMs.max)
            .optional()
            .describe('ms, 0 to 250'),
          damping: z.number().min(0).max(1).optional().describe('0-1 fraction of treble loss'),
          wet: z
            .number()
            .min(0)
            .max(REVERB_RANGES.wet.max)
            .optional()
            .describe('reverb level as a multiple, 0 to 2'),
        })
        .optional(),
      keepSounds: z
        .boolean()
        .optional()
        .describe(
          "true keeps every track's instrument sound in the file, so it sounds the same in later versions; false lets the tracks follow the app's presets",
        ),
    })
    .describe(
      'Master reverb, drive, gain, soft-clip limiter, gentle compression, and whether the file keeps its instrument sounds',
    ),
  setMeta: z
    .strictObject({
      op: z.literal('setMeta'),
      title: z.string().max(200).optional(),
      // the common metadata (docs/format/README.md, Common metadata): checked by readMetadata
      // as setDocumentInfo checks it; "" or [] removes a field
      description: z.string().optional(),
      keywords: z.array(z.string()).optional(),
      authors: z
        .array(z.strictObject({ name: z.string(), role: z.string().optional() }))
        .optional()
        .describe(
          '[{name, role?}] in order; role composer, lyricist, arranger, artist, editor, translator, illustrator or author (the default)',
        ),
      license: z.string().optional().describe('an SPDX expression ("CC-BY-4.0")'),
      licenseText: z.string().optional().describe('other terms in words, or their URL'),
      source: z.string().optional(),
      language: z.array(z.string()).optional().describe('BCP 47 tags, the primary first'),
    })
    .describe('Title, authors and the other song metadata'),
  addTrack: z
    .strictObject({
      op: z.literal('addTrack'),
      kind: z.enum(['notes', 'auto']).optional().describe('default notes'),
      role: z
        .enum(TRACK_ROLES)
        .optional()
        .describe(
          "melody (notes tracks only, the default), pad, arp, bass or drums: the instrument, mix and (auto) pattern of the new score's track of that role",
        ),
      drum: z.enum(DRUM_PARTS).optional().describe('the kit part of a drums track (default kick)'),
      preset: z
        .enum(PRESET_NAMES as [string, ...string[]])
        .optional()
        .describe("instrument (default: the role's)"),
      name: z.string().min(1).max(80).optional().describe("default: the role's track name"),
      id: z
        .string()
        .regex(/^[A-Za-z0-9_-]{1,40}$/)
        .optional()
        .describe('default: made from the name'),
      at: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe('1-based place in the track list (default: last)'),
    })
    .describe('Add a notes track, or an auto track that plays from the chord symbols'),
  deleteTrack: z
    .strictObject({ op: z.literal('deleteTrack'), track: z.string().min(1) })
    .describe('Delete a track with its notes and pattern overrides; a score keeps one track'),
  duplicateTrack: z
    .strictObject({
      op: z.literal('duplicateTrack'),
      track: z.string().min(1),
      name: z.string().min(1).max(80).optional().describe("the copy's name (default: the same)"),
    })
    .describe('Copy a track right after itself: notes, pattern overrides, instrument and mix'),
  moveTrack: z
    .strictObject({
      op: z.literal('moveTrack'),
      track: z.string().min(1),
      to: z.number().int().min(1).describe('1-based place in the track list'),
    })
    .describe('Move a track to another place in the track list'),
  setTrackName: z
    .strictObject({
      op: z.literal('setTrackName'),
      track: z.string().min(1),
      name: z.string().trim().min(1).max(80).describe('trimmed; stored and exported as given'),
    })
    .describe('Rename a track; its id, notes and sound stay'),
  setTrackClef: staff.setTrackClefSchema,
  setTrackTranspose: staff.setTrackTransposeSchema,
  setTrackTab: staff.setTrackTabSchema,
  respellNotes: staff.respellNotesSchema,
  freezeTrack: z
    .strictObject({ op: z.literal('freezeTrack'), track: z.string().min(1) })
    .describe(
      'Turn an auto track into a notes track holding exactly the notes it played, so it sounds the same and can be edited',
    ),
  moveNotes: z
    .strictObject({
      op: z.literal('moveNotes'),
      section: sectionRef,
      notes: z.array(selectedNote).min(1).max(256).describe('the selected notes'),
      track: trackRef.optional(),
      ...pitchShift,
      ticks: z
        .number()
        .int()
        .min(-3072)
        .max(3072)
        .optional()
        .describe('move the onset of one note in its bar (192 a whole; on the 64th grid)'),
    })
    .describe('Move selected notes by steps or semitones, and one note in time inside its bar'),
  addNotesAt: z
    .strictObject({
      op: z.literal('addNotesAt'),
      section: sectionRef,
      track: trackRef.optional(),
      voice: voiceNo.optional(),
      notes: z.array(timedNote).min(1).max(2000),
    })
    .describe(
      "Write notes by time. at counts ticks from the bar's start (48 per quarter) and ticks gives the sounding length. Fill rests and add pitches to sounding chords, tying across different lengths and bar lines. A new note cuts short the same pitch.",
    ),
  reshapeNotes: z
    .strictObject({
      op: z.literal('reshapeNotes'),
      section: sectionRef,
      track: trackRef.optional(),
      notes: z.array(selectedNote).min(1).max(2000),
      moveTicks: z.number().optional().describe('ticks, negative: earlier'),
      semitones: z.number().int().optional().describe('semitones, negative: down'),
      lengthen: z.number().optional().describe('ticks, negative: shorter'),
      vel,
      remove: z.literal(true).optional(),
    })
    .describe(
      'Move sounding notes by moveTicks and semitones, change their length by lengthen ticks (negative to shorten), set velocity or remove them (remove alone). A tied chain counts once. Omit pitch for every pitch of the event.',
    ),
  deleteNotes: z
    .strictObject({
      op: z.literal('deleteNotes'),
      section: sectionRef,
      bar: barNo,
      note: noteNo.optional().describe('first event of the first bar (default 1)'),
      toBar: barNo.optional().describe('last bar (default: bar)'),
      toNote: noteNo.optional().describe('last event of the last bar (default: its last)'),
      track: trackRef.optional(),
      voice: voiceNo.optional(),
    })
    .describe('Turn a range of one voice into rests (grace notes are removed); cut = copy + this'),
  clearBars: z
    .strictObject({
      op: z.literal('clearBars'),
      section: sectionRef,
      bar: barNo,
      toBar: barNo.optional().describe('last bar (default: bar)'),
      tracks: z
        .array(z.string().min(1))
        .min(1)
        .max(64)
        .optional()
        .describe('default: every notes track'),
      chords: z.boolean().optional().describe('remove the chord symbols too (default false)'),
    })
    .describe('Empty whole bars of notes tracks (full-bar rests)'),
  paste: z
    .strictObject({
      op: z.literal('paste'),
      section: sectionRef,
      bar: barNo,
      note: noteNo.optional().describe('a notes clip goes in at this event (default 1)'),
      track: trackRef.optional(),
      voice: voiceNo.optional(),
      tracks: z
        .array(z.string().min(1))
        .min(1)
        .max(64)
        .optional()
        .describe(
          "a bars clip's destination tracks, in order (default: the notes tracks from track on)",
        ),
      mode: z
        .enum(['overwrite', 'insert'])
        .optional()
        .describe(
          'overwrite (default) writes over what is there; insert pushes it right (notes) or adds bars',
        ),
      clip: pasteClipSchema.describe(
        'the clipboard payload {format: "gladmusic-clip", version: 1, kind, …}; pitches may be note names ("F#5") and durations "4", "8." as in setNote',
      ),
    })
    .describe('Paste a clipboard payload: notes into one voice, or whole bars into tracks'),
  setLyric: z
    .strictObject({
      op: z.literal('setLyric'),
      ...eventAddress,
      version: lyricVersionRef.optional(),
      lang: lyricWordsLang.optional(),
      verse: z.number().int().min(1).max(8).optional().describe('1-based verse, default 1'),
      text: z.string().min(1).max(40).nullable().describe('the syllable; null removes it'),
      syllabic: z
        .enum(['single', 'begin', 'middle', 'end'])
        .optional()
        .describe('its place in the word (default single)'),
      extend: z.boolean().optional().describe('a melisma line over the following notes'),
    })
    .describe("Set or remove one note's syllable of a verse"),
  setLyrics: z
    .strictObject({
      op: z.literal('setLyrics'),
      section: sectionRef,
      bar: barNo,
      note: noteNo.optional().describe('the first note (default 1)'),
      track: trackRef.optional(),
      voice: voiceNo.optional(),
      version: lyricVersionRef.optional(),
      lang: lyricWordsLang.optional(),
      verse: z.number().int().min(1).max(8).optional().describe('1-based verse, default 1'),
      text: z
        .string()
        .min(1)
        .max(4000)
        .describe(
          'one syllable per note: spaces end words, hyphens split a word ("Hel-lo my friend" fills 4 notes), "_" holds a syllable over one more note; a line of more than 40 characters without spaces is spread over the notes',
        ),
    })
    .describe('Write a phrase of lyrics over successive notes, skipping rests and tied notes'),
  addLyricVersion: z
    .strictObject({
      op: z.literal('addLyricVersion'),
      lang: lyricLang,
      name: lyricVersionName.optional(),
      id: lyricVersionRef
        .optional()
        .describe('the new version id (default: the language in lower case, "de", then "de-2")'),
      copyFrom: lyricVersionRef.optional().describe('copy every syllable of this version'),
    })
    .describe(
      "Add a lyric version: the song's words in another language, or another set of words; the first version becomes the default",
    ),
  renameLyricVersion: z
    .strictObject({
      op: z.literal('renameLyricVersion'),
      version: lyricVersionRef,
      name: lyricVersionName.nullable().optional().describe('its label; null removes it'),
      lang: lyricLang.optional(),
    })
    .describe("Change a lyric version's label or language"),
  deleteLyricVersion: z
    .strictObject({ op: z.literal('deleteLyricVersion'), version: lyricVersionRef })
    .describe('Delete a lyric version and all its syllables'),
  selectLyricVersion: z
    .strictObject({ op: z.literal('selectLyricVersion'), version: lyricVersionRef })
    .describe('Make a lyric version the default: the one the score shows and exports write'),
  harmonize: z
    .strictObject({
      op: z.literal('harmonize'),
      section: sectionRef,
      bar: barNo.optional().describe('first bar (default 1)'),
      toBar: barNo.optional().describe('last bar (default: the last)'),
      track: trackRef.optional().describe('the melody (default: the first notes track)'),
      voice: voiceNo.optional(),
    })
    .describe("Replace the bars' chord symbols with chords suggested from the melody (rule-based)"),
  transposePiece: z
    .strictObject({
      op: z.literal('transposePiece'),
      semitones: z.number().int().min(-24).max(24).describe('semitones, up (positive) or down'),
    })
    .describe(
      'Transpose the whole piece: every note of the notes tracks (not drum voices), every chord symbol and every key',
    ),
  stretchRhythm: z
    .strictObject({
      op: z.literal('stretchRhythm'),
      factor: z
        .union([z.literal(2), z.literal(0.5)])
        .describe('2 doubles every note value, 0.5 halves it'),
      section: sectionRef
        .optional()
        .describe('only these bars of one section (default: the whole song)'),
      bar: barNo.optional().describe('first bar (default 1)'),
      toBar: barNo.optional().describe('last bar (default: bar, or the last bar without bar)'),
    })
    .describe(
      'Double or halve every note value of the notes tracks (rests, chords, grace notes, tuplets) in the whole song or a bar range; time signature and tempo stay, the music is re-barred and later bars move',
    ),
  setReference: z
    .strictObject({
      op: z.literal('setReference'),
      name: referenceFields.name.optional(),
      hash: referenceFields.hash.optional(),
      size: referenceFields.size.optional(),
      offsetMs: referenceFields.offsetMs.optional(),
      volume: referenceFields.volume.optional(),
      muted: referenceFields.muted.optional().describe('true: playback leaves it out'),
    })
    .describe(
      "The song's reference recording, described (its sound stays on the device or is given to music render --reference): the first setReference needs name, hash (SHA-256 of the file) and size; then any field it names changes",
    ),
  clearReference: z
    .strictObject({ op: z.literal('clearReference') })
    .describe('Remove the reference recording from the song'),
  detectTempo: z
    .strictObject({
      op: z.literal('detectTempo'),
      file: z
        .string()
        .trim()
        .min(1)
        .max(1024)
        .optional()
        .describe(
          "path of a local WAV or FLAC file (required on the command line and MCP); in the editor's AI panel leave it out to hear the song's reference recording",
        ),
    })
    .describe(
      "Send alone: hear a recording's tempo (its first 3 minutes) and write it as the song tempo (setGlobal bpm)",
    ),
} as const

export type MusicOpName = keyof typeof OP_SCHEMAS
export const MUSIC_OP_NAMES = Object.keys(OP_SCHEMAS) as MusicOpName[]
export type MusicOp = { [K in MusicOpName]: z.infer<(typeof OP_SCHEMAS)[K]> }[MusicOpName]
