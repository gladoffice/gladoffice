// SPDX-License-Identifier: Apache-2.0
/**
 * The clipboard (docs/spec/music.md, Clipboard): a selection copied into a portable,
 * versioned JSON payload, pasted back by the `paste` op, and the same content as a
 * MusicXML document for other applications. Copying is pure; cut is a copy and the
 * matching delete op in one batch.
 */
import { z } from 'zod'
import { exportScore } from './interchange/musicxml-export'
import {
  barEvents,
  validDuration,
  type Duration,
  type DurationBase,
  defaultMaster,
  defaultMix,
  defaultParams,
  sectionContexts,
  rests,
  tupletGroupAt,
  voiceEvents,
  voiceTicks,
  type ChordSlot,
  type InstrumentPreset,
  type MusicDoc,
  type NoteEvent,
  type TimeSig,
  type TrackClef,
  type VoiceNo,
} from './model'
import { MAX_EVENTS, durationSchema, lyricSchema, noteEventSchema } from './file'
import { hasClefs, heldClefs, setBarClef } from './clefs'
import { parsePitchName } from './theory'
import { takeTicks } from './voice-edit'
import { MAX_LYRIC_VERSIONS, declareLyricVersions, type LyricVersions } from './lyric-versions'
import { LYRIC_VERSES, PRESET_NAMES, TRACK_CLEFS, barTicks } from './model'

export const CLIP_FORMAT = 'gladmusic-clip'
export const CLIP_VERSION = 1
/** The system clipboard type of the JSON payload. */
export const CLIP_MIME = 'application/vnd.gladoffice.music-clip+json'
/** The system clipboard type of the MusicXML copy, as MusicXML 4.0 registers it. */
export const MUSICXML_CLIP_MIME = 'application/vnd.recordare.musicxml+xml'

/** A range of one voice: its events in order, across bar lines (no `voice` field). */
export interface NotesClip {
  format: typeof CLIP_FORMAT
  version: typeof CLIP_VERSION
  kind: 'notes'
  events: NoteEvent[]
}
export interface ClipBar {
  /** the bar's length in ticks where it was copied */
  ticks: number
  timeSig: TimeSig
  key: string
  /** present when chords were copied (an empty list clears them on paste) */
  chords?: ChordSlot[]
  /** per clip track, every voice */
  notes: NoteEvent[][]
  /** per clip track, the clef change it is read in; null: the track's own clef */
  clefs?: (TrackClef | null)[]
}
/** Whole bars of chosen notes tracks. */
export interface BarsClip {
  format: typeof CLIP_FORMAT
  version: typeof CLIP_VERSION
  kind: 'bars'
  tracks: { name: string; preset: InstrumentPreset }[]
  bars: ClipBar[]
}
export type MusicClip = NotesClip | BarsClip

/**
 * A clip whose events follow `event`: the clipboard's own events, or the `paste` op's,
 * which also take note names and duration strings (`pasteClipSchema`).
 */
const clipOf = <E extends z.ZodType>(event: E) =>
  z.discriminatedUnion('kind', [
    z.strictObject({
      format: z.literal(CLIP_FORMAT),
      version: z.literal(CLIP_VERSION),
      kind: z.literal('notes'),
      events: z.array(event).max(4096).min(1),
    }),
    z.strictObject({
      format: z.literal(CLIP_FORMAT),
      version: z.literal(CLIP_VERSION),
      kind: z.literal('bars'),
      tracks: z
        .array(
          z.strictObject({
            name: z.string().max(80),
            preset: z.enum(PRESET_NAMES as [string, ...string[]]),
          }),
        )
        .min(1)
        .max(64),
      bars: z
        .array(
          z.strictObject({
            ticks: z
              .number()
              .int()
              .min(1)
              .max(16 * 192)
              .describe('the bar length in ticks, 192 a whole note'),
            timeSig: z.tuple([
              z.number().int().min(1).max(16),
              z.union([z.literal(2), z.literal(4), z.literal(8)]),
            ]),
            key: z.string().max(20),
            chords: z
              .array(
                z.strictObject({
                  beat: z.number().int().min(1).max(32).describe('1-based beat of the bar'),
                  symbol: z.string().max(32),
                }),
              )
              .optional(),
            notes: z.array(z.array(event).max(MAX_EVENTS)),
            clefs: z.array(z.enum(TRACK_CLEFS).nullable()).optional(),
          }),
        )
        .min(1)
        .max(512),
    }),
  ])

const clipSchema = clipOf(noteEventSchema)

/** A pitch as a MIDI number or a note name, stored as the MIDI number. */
const pitchInput = z
  .union([z.number(), z.string()])
  .transform((value, ctx) => {
    const midi = typeof value === 'number' ? value : parsePitchName(value)
    if (midi !== undefined && Number.isInteger(midi) && midi >= 0 && midi <= 127) return midi
    ctx.addIssue({
      code: 'custom',
      message: `expected a MIDI number 0-127 or a note name such as "F#5", got ${JSON.stringify(value)}`,
    })
    return z.NEVER
  })
  .describe('MIDI number 0-127 or note name such as "F#5"')
/** A duration as `{base, dots?}` or the short form "4", "8.", stored as `{base, dots?}`. */
const durationInput = z
  .union([durationSchema, z.string()])
  .transform((value, ctx): Duration => {
    if (typeof value !== 'string') return value
    const match = /^(1|2|4|8|16|32|64)(\.{0,2})$/.exec(value)
    const dur: Duration | undefined = match
      ? match[2]
        ? { base: Number(match[1]) as DurationBase, dots: match[2].length as 1 | 2 }
        : { base: Number(match[1]) as DurationBase }
      : undefined
    if (dur && validDuration(dur)) return dur
    ctx.addIssue({
      code: 'custom',
      message: `expected {base, dots?} or "1", "2", "4", "8", "16", "32", "64" with up to two dots (whole = 1), got ${JSON.stringify(value)}`,
    })
    return z.NEVER
  })
  .describe('{base, dots?} or "4", "8.", "16" (whole = 1)')

/** The `paste` op's clip: pitches may be note names and durations short strings (audit U9). */
export const pasteClipSchema = clipOf(
  noteEventSchema.extend({
    pitch: pitchInput.nullable(),
    chord: z.array(pitchInput).min(1).max(15).optional(),
    dur: durationInput,
    // a pasted syllable without a version goes to the song's default (fitPastedLyrics)
    lyric: z
      .array(
        lyricSchema.extend({
          version: lyricSchema.shape.version
            .optional()
            .describe("the lyric version (default: the song's default version)"),
        }),
      )
      .min(1)
      .max(LYRIC_VERSES * MAX_LYRIC_VERSIONS)
      .optional(),
  }),
)

/** What a copy takes: a range of one voice, or whole bars of chosen tracks. */
export type ClipSelection =
  | {
      kind: 'notes'
      section: string
      bar: number
      /** first event of the first bar (default 1) */
      note?: number
      toBar?: number
      /** last event of the last bar (default: its last) */
      toNote?: number
      track?: string
      voice?: VoiceNo
    }
  | {
      kind: 'bars'
      section: string
      bar: number
      toBar?: number
      /** notes tracks (default: every notes track) */
      tracks?: string[]
      /** copy the chord symbols too (default true) */
      chords?: boolean
    }

const strip = (e: NoteEvent): NoteEvent => {
  const { voice: _voice, ...rest } = structuredClone(e)
  return rest
}

/** Copy a selection into a clip (docs/spec/music.md, Clipboard). Throws on a bad address. */
export function copySelection(doc: MusicDoc, selection: ClipSelection): MusicClip {
  const section = doc.sections.find((s) => s.id === selection.section)
  if (!section) throw new Error(`unknown section "${selection.section}"`)
  const first = selection.bar
  const last = selection.toBar ?? first
  if (first < 1 || last > section.bars.length || last < first)
    throw new Error(`bars ${first}-${last} are outside the section (1-${section.bars.length})`)
  const contexts = sectionContexts(doc, section)
  if (selection.kind === 'bars') {
    const tracks = (
      selection.tracks ?? doc.tracks.filter((t) => t.kind === 'notes').map((t) => t.id)
    ).map((id) => {
      const track = doc.tracks.find((t) => t.id === id)
      if (!track || track.kind !== 'notes') throw new Error(`"${id}" is not a notes track`)
      return track
    })
    const held = hasClefs(doc) && heldClefs(doc)
    return {
      format: CLIP_FORMAT,
      version: CLIP_VERSION,
      kind: 'bars',
      tracks: tracks.map((t) => ({ name: t.name, preset: t.instrument.preset })),
      bars: section.bars.slice(first - 1, last).map((bar, k) => {
        const context = contexts[first - 1 + k]!
        return {
          ticks: context.ticks,
          timeSig: [context.timeSig[0], context.timeSig[1]],
          key: context.key,
          ...(selection.chords !== false ? { chords: structuredClone(bar.chords ?? []) } : {}),
          notes: tracks.map((t) => structuredClone(barEvents(doc, bar, t.id, context.ticks))),
          ...(held ? { clefs: tracks.map((t) => held.get(bar)!.held[t.id] ?? null) } : {}),
        }
      }),
    }
  }
  const track =
    selection.track === undefined
      ? doc.tracks.find((t) => t.kind === 'notes')
      : doc.tracks.find((t) => t.id === selection.track)
  if (!track || track.kind !== 'notes') throw new Error('copy needs a notes track')
  const voice = selection.voice ?? 1
  const out: NoteEvent[] = []
  for (let b = first; b <= last; b++) {
    const list = voiceEvents(
      barEvents(doc, section.bars[b - 1]!, track.id, contexts[b - 1]!.ticks),
      voice,
    )
    if (!list.length) continue
    let from = b === first && selection.note ? selection.note - 1 : 0
    let to = b === last && selection.toNote ? selection.toNote - 1 : list.length - 1
    if (from >= list.length || to >= list.length || to < from)
      throw new Error(`notes out of range in bar ${b} (1-${list.length})`)
    // a range takes whole tuplet groups, and the grace notes before its first note
    from = tupletGroupAt(list, from)?.first ?? from
    to = tupletGroupAt(list, to)?.last ?? to
    while (from > 0 && list[from - 1]!.grace) from--
    while (to > from && list[to]!.grace) to--
    out.push(...list.slice(from, to + 1).map(strip))
  }
  if (!out.length) throw new Error('nothing to copy')
  const tail = out.at(-1)!
  delete tail.tie
  return { format: CLIP_FORMAT, version: CLIP_VERSION, kind: 'notes', events: out }
}

/** The delete op that, after the copy, makes a cut. */
export function deleteSelectionOp(selection: ClipSelection): Record<string, unknown> {
  if (selection.kind === 'bars')
    return {
      op: 'clearBars',
      section: selection.section,
      bar: selection.bar,
      ...(selection.toBar !== undefined ? { toBar: selection.toBar } : {}),
      ...(selection.tracks ? { tracks: selection.tracks } : {}),
      ...(selection.chords !== false ? { chords: true } : {}),
    }
  const { kind: _kind, ...rest } = selection
  return { op: 'deleteNotes', ...rest }
}

/** Parse a payload read from the clipboard: the clip, or undefined when it is not one. */
export function parseClip(text: string): MusicClip | undefined {
  try {
    const parsed = clipSchema.safeParse(JSON.parse(text))
    return parsed.success ? (parsed.data as MusicClip) : undefined
  } catch {
    return undefined
  }
}

/**
 * The clip as a small score: one section, a notes track per clip track, bars of the
 * clip's lengths (a notes clip flows over bars of `timeSig`, cut at their lines).
 */
export function clipScore(
  clip: MusicClip,
  {
    key = 'C major',
    timeSig = [4, 4] as TimeSig,
    bpm = 100,
    lyrics,
  }: {
    key?: string
    timeSig?: TimeSig
    bpm?: number
    /** the copied song's lyric versions: the clip's words in its default, in its language */
    lyrics?: LyricVersions
  } = {},
): MusicDoc {
  const doc: MusicDoc = {
    format: 'gladmusic',
    schema: 2,
    meta: { title: 'Clipboard' },
    global: { bpm, key, timeSig: [timeSig[0], timeSig[1]] },
    seed: 1,
    sections: [{ id: 'clip', name: 'Clip', bars: [] }],
    form: ['clip'],
    tracks: [],
    master: defaultMaster(),
  }
  const track = (name: string, preset: InstrumentPreset, i: number) => ({
    id: `t${i + 1}`,
    name,
    kind: 'notes' as const,
    instrument: { preset, params: defaultParams(preset) },
    mix: defaultMix(),
  })
  const section = doc.sections[0]!
  if (clip.kind === 'bars') {
    doc.global.key = clip.bars[0]!.key
    doc.global.timeSig = [clip.bars[0]!.timeSig[0], clip.bars[0]!.timeSig[1]]
    doc.tracks = clip.tracks.map((t, i) => track(t.name, t.preset, i))
    let key = doc.global.key
    let sig = doc.global.timeSig
    for (const b of clip.bars) {
      section.bars.push({
        notes: Object.fromEntries(
          b.notes.map((events, i) => [`t${i + 1}`, structuredClone(events)]),
        ),
        ...(b.chords?.length ? { chords: structuredClone(b.chords) } : {}),
        ...(b.key !== key ? { key: b.key } : {}),
        ...(b.timeSig[0] !== sig[0] || b.timeSig[1] !== sig[1] ? { timeSig: b.timeSig } : {}),
        ...(b.ticks !== barTicks(b.timeSig) ? { partial: b.ticks } : {}),
      })
      key = b.key
      sig = b.timeSig
      const before = clip.bars[section.bars.length - 2]?.clefs
      b.clefs?.forEach((clef, i) => {
        if (clef && clef !== before?.[i]) setBarClef(section.bars.at(-1)!, `t${i + 1}`, clef)
      })
    }
    declareLyricVersions(doc, lyrics)
    return doc
  }
  doc.tracks = [track('Clip', 'piano', 0)]
  let rest = structuredClone(clip.events)
  const length = barTicks(doc.global.timeSig)
  while (rest.length) {
    const { chunk, rest: next } = takeTicks(rest, length)
    // the last bar is padded with rests
    section.bars.push({ notes: { t1: [...chunk, ...rests(length - voiceTicks(chunk))] } })
    rest = next
  }
  declareLyricVersions(doc, lyrics)
  return doc
}

/** The clip as a MusicXML 4.0 document for other applications' clipboards. */
export function clipToMusicXml(
  clip: MusicClip,
  context: Parameters<typeof clipScore>[1] = {},
): string {
  return exportScore(clipScore(clip, context)).text
}
