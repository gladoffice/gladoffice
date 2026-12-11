// SPDX-License-Identifier: Apache-2.0
// The score drawing's constants and VexFlow notes (notation.ts): durations, ornaments, stems, placed notes.
import {
  Annotation,
  Articulation,
  Fraction,
  GraceNote,
  Modifier,
  Ornament,
  Dot,
  Stave,
  StaveNote,
  Stroke,
} from 'vexflow/core'
import {
  TICKS_PER_WHOLE,
  durationTicks,
  spell,
  type KeyInfo,
  type OrnamentType,
  type VoiceNo,
  type WrittenAlter,
} from '@gladoffice/music-core'
import { beatKey, isRest, type Clef, type StaffEvent } from './staff-events'

/** Accompaniment notes: a lighter document ink, the same in both themes and in exports. */
export const LIGHT_INK = '#5c5c5c'

/** The first stave's top in the system: room above for chord symbols and high notes. */
export const STAVE_Y = 144
/** From one staff's top to the next one's, with room for ledger lines between them. */
export const STAFF_GAP = 152
/** Lyrics: the words' size, a verse's line height, and their baseline below the staff. */
export { LYRIC_SIZE } from './lyric-text'
export const LYRIC_LINE = 20
export const LYRIC_GAP = 26
/** below the dynamics and hairpins a staff has, and below its pedal marks */
export const LYRIC_BELOW_DYNAMICS = 50
export const LYRIC_BELOW_PEDAL = 80
/** Below the last stave: low notes and their stems. */
const BELOW = 152

export const systemHeight = (staves: number) => STAVE_Y + (staves - 1) * STAFF_GAP + BELOW

const DURATIONS: Record<number, string> = {
  1: 'w',
  2: 'h',
  4: 'q',
  8: '8',
  16: '16',
  32: '32',
  64: '64',
}
/** Where a rest sits: a whole rest hangs from the fourth line, others centre on the third. */
const REST_KEYS: Record<Clef, { whole: string; other: string }> = {
  treble: { whole: 'd/5', other: 'b/4' },
  bass: { whole: 'f/3', other: 'd/3' },
  alto: { whole: 'e/4', other: 'c/4' },
  tenor: { whole: 'c/4', other: 'a/3' },
  percussion: { whole: 'd/5', other: 'b/4' },
}

function keyOf(midi: number, key: KeyInfo): string {
  const s = spell(midi, key)
  const accidental = s.alt > 0 ? '#'.repeat(s.alt) : s.alt < 0 ? 'b'.repeat(-s.alt) : ''
  return `${'cdefgab'[s.letter]}${accidental}/${s.octave}`
}

/**
 * VexFlow's ornament names. Its `mordent` is the short trill (an inverted mordent, upper
 * auxiliary) and its `mordentInverted` the mordent with the stroke (lower auxiliary).
 */
const ORNAMENT_CODES: Record<OrnamentType, string> = {
  trill: 'tr',
  turn: 'turn',
  delayedTurn: 'turn',
  invertedTurn: 'turnInverted',
  delayedInvertedTurn: 'turnInverted',
  mordent: 'mordentInverted',
  invertedMordent: 'mordent',
}
const ACCIDENTAL_CODES: Record<WrittenAlter, string> = {
  [-2]: 'bb',
  [-1]: 'b',
  0: 'n',
  1: '#',
  2: '##',
}

/** Indexes of the events drawn at twice their value: both notes of a two-note tremolo. */
function tremoloPairs(events: StaffEvent[]): Set<number> {
  const doubled = new Set<number>()
  events.forEach((e, i) => {
    if (!e.trem?.pair || e.grace) return
    const next = events.findIndex((other, j) => j > i && !other.grace)
    if (next < 0) return
    doubled.add(i)
    doubled.add(next)
  })
  return doubled
}

/** A drawn stem: its x and its two ends, top first. */
export function stemOf(note: StaveNote): { x: number; top: number; bottom: number } {
  const { topY, baseY } = note.getStemExtents()
  return { x: note.getStemX(), top: Math.min(topY, baseY), bottom: Math.max(topY, baseY) }
}

/**
 * One bar of one staff as VexFlow notes; a bar that is one rest is a whole-measure rest.
 * `shifts` moves each event's drawn pitches by semitones (an ottava line over it).
 */
export function staveNotes(
  events: StaffEvent[],
  clef: Clef,
  key: KeyInfo,
  barTicks: number,
  partial = false,
  shifts: number[] = [],
): StaveNote[] {
  const fullRest =
    !partial &&
    events.length === 1 &&
    isRest(events[0]!) &&
    durationTicks(events[0]!.dur) === barTicks
  const lines = clef === 'percussion' ? 'treble' : clef
  const doubled = tremoloPairs(events)
  return events.map((event, i) => {
    const rest = isRest(event)
    // A two-note tremolo is drawn at twice its value; the formatter keeps its own ticks.
    const twice = doubled.has(i) && event.dur.base > 1
    const base = twice ? event.dur.base / 2 : event.dur.base
    const keys = fullRest
      ? [REST_KEYS[clef].whole]
      : rest
        ? [event.dur.base === 1 ? REST_KEYS[clef].whole : REST_KEYS[clef].other]
        : event.perc?.length
          ? event.perc
          : event.pitches!.map((p) => keyOf(p + (shifts[i] ?? 0), key))
    const options = {
      autoStem: true,
      keys,
      duration: fullRest ? 'wr' : `${DURATIONS[base]}${rest ? 'r' : ''}`,
      dots: fullRest ? 0 : (event.dur.dots ?? 0),
      clef: lines,
      alignCenter: fullRest,
      ...(fullRest ? { durationOverride: new Fraction(barTicks, TICKS_PER_WHOLE) } : {}),
      ...(twice
        ? { durationOverride: new Fraction(durationTicks(event.dur), TICKS_PER_WHOLE) }
        : {}),
    }
    const note = event.grace
      ? new GraceNote({ ...options, slash: event.grace === 'acciaccatura' })
      : new StaveNote(options)
    for (let d = 0; d < (fullRest ? 0 : (event.dur.dots ?? 0)); d++)
      Dot.buildAndAttach([note], { all: true })
    // VexFlow's own codes: only they may sit in a staff space; a raw glyph goes above the staff.
    const arts = {
      staccato: 'a.',
      accent: 'a>',
      tenuto: 'a-',
      fermata: 'a@a',
      staccatissimo: 'av',
      marcato: 'a^',
    }
    for (const art of event.art ?? [])
      note.addModifier(new Articulation(arts[art]).setPosition(Modifier.Position.ABOVE), 0)
    // A rolled chord: a wavy line before it, ending in a downward arrowhead for `down`.
    if (event.arp && !rest && !event.perc?.length && keys.length > 1)
      note.addModifier(
        new Stroke(
          event.arp === 'down' ? Stroke.Type.ROLL_UP : Stroke.Type.ARPEGGIO_DIRECTIONLESS,
          { allVoices: false },
        ),
        0,
      )
    if (event.orn && !rest) {
      const ornament = new Ornament(ORNAMENT_CODES[event.orn.type])
      if (event.orn.type === 'delayedTurn' || event.orn.type === 'delayedInvertedTurn')
        ornament.setDelayed(true)
      if (event.orn.accUpper !== undefined)
        ornament.setUpperAccidental(ACCIDENTAL_CODES[event.orn.accUpper])
      if (event.orn.accLower !== undefined)
        ornament.setLowerAccidental(ACCIDENTAL_CODES[event.orn.accLower])
      note.addModifier(ornament, 0)
    }
    if (event.dyn)
      note.addModifier(
        new Annotation(event.dyn)
          .setFont('serif', 14, 'bold', 'italic')
          .setVerticalJustification(Annotation.VerticalJustify.BOTTOM),
        0,
      )
    return note
  })
}

export type Placed = {
  note: StaveNote
  event: StaffEvent
  start: number
  ticks: number
  index: number
  voice: VoiceNo
  stave: Stave
  /** the bar's length in ticks */
  barTicks: number
  /** the bar has several voices on this staff: stems follow the voice */
  multi: boolean
}

/**
 * A Bravura rest's ink below and above its key line, in staff spaces, measured from the
 * drawn glyphs (VexFlow draws a whole rest under its line, a half rest on it).
 */
export const REST_INK: Record<string, [below: number, above: number]> = {
  w: [0.5, 0],
  h: [0, 0.6],
  q: [1.5, 1.5],
  '8': [1, 0.75],
  '16': [2, 0.75],
  '32': [2, 1.75],
  '64': [3, 1.75],
}
/** free room between a moved rest and the nearest notehead, in staff spaces */
const REST_CLEARANCE = 0.25
/** how far past the outer staff line a moved rest may reach, in staff spaces */
const REST_REACH = 4

/**
 * Rests on a staff of several voices (docs/spec/music/editor.md, Schema 2 notation): an
 * up-stem voice's rest moves up and a down-stem voice's down, by whole staff spaces (at
 * least one), until it clears the noteheads of the other voices sounding in its span and
 * their rests already moved, but no further than REST_REACH outside the staff. Higher
 * voices go first, so voice 1 ends outermost above and voice 2 below. VexFlow's own shift
 * moves a rest one space, and only past a note starting with it.
 */
function placeVoiceRests(placed: Placed[]) {
  const sounding = placed.filter((p) => !p.event.grace && !p.note.isRest())
  const rests = placed
    .filter((p) => p.note.isRest() && REST_INK[p.note.getDuration()])
    .sort((a, b) => b.voice - a.voice)
  const moved: Placed[] = []
  for (const rest of rests) {
    const ink = REST_INK[rest.note.getDuration()]!
    const during = (p: Placed) =>
      p.voice !== rest.voice && p.start < rest.start + rest.ticks && rest.start < p.start + p.ticks
    const heads = sounding.filter(during).flatMap((p) => p.note.getKeyProps().map((k) => k.line))
    if (!heads.length) continue
    const spans = [
      ...heads.map((h) => [h - 0.5, h + 0.5]),
      ...moved.filter(during).map((p) => {
        const [below, above] = REST_INK[p.note.getDuration()]!
        return [p.note.getKeyLine(0) - below, p.note.getKeyLine(0) + above]
      }),
    ]
    const line = rest.note.getKeyLine(0)
    const up = rest.voice % 2 === 1
    const needed = up
      ? Math.max(...spans.map((s) => s[1]!)) + REST_CLEARANCE - (line - ink[0])
      : line + ink[1] - (Math.min(...spans.map((s) => s[0]!)) - REST_CLEARANCE)
    // VexFlow counts staff lines 1 (bottom) to 5 (top)
    const reach = up ? 5 + REST_REACH - ink[1] - line : line - ink[0] - 1 + REST_REACH
    const move = Math.max(1, Math.min(Math.ceil(needed), Math.floor(reach)))
    rest.note.setKeyLine(0, up ? line + move : line - move)
    restLines.set(rest.note, up ? line + move : line - move)
    moved.push(rest)
  }
}
const restLines = new WeakMap<StaveNote, number>()
/** VexFlow's formatter takes a third voice for the lowest and shifts its rests again. */
export function keepRestLines(placed: Placed[]) {
  for (const { note } of placed) {
    const line = restLines.get(note)
    if (line !== undefined && note.getKeyLine(0) !== line) note.setKeyLine(0, line)
  }
}

const HEAD_SIDE = new Set(['a.', 'av', 'a>', 'a-'])
/**
 * Staccato, staccatissimo, accent and tenuto sit on the notehead's side away from the stem,
 * in the next free staff space (VexFlow's own placement), or at the stem's end where the
 * staff has several voices (the head side is the other voice's room); fermata and marcato
 * stay above. Run once the stems are settled (voices, beams) and before formatting, which
 * stacks the marks by side.
 */
function faceArticulations(placed: Placed[], multi: boolean) {
  for (const { note } of placed)
    for (const mark of note.getModifiersByType(Articulation.CATEGORY) as Articulation[]) {
      if (!HEAD_SIDE.has(mark.type)) continue
      const below = (note.getStemDirection() === 1) !== multi
      mark.setPosition(below ? Modifier.Position.BELOW : Modifier.Position.ABOVE)
      // reset() picks the glyph for the side (accent and tenuto differ below); it is protected
      ;(mark as unknown as { reset(): void }).reset()
    }
}

/** A staff's voices once their stems are settled, before formatting. */
export function settleVoices(voices: { placed: Placed[] }[], multi: boolean) {
  const placed = voices.flatMap((v) => v.placed)
  if (multi) placeVoiceRests(placed)
  faceArticulations(placed, multi)
}

export const near = (p: Placed, x0: number, x1: number) => {
  const x = p.note.getAbsoluteX()
  return x + 14 >= x0 && x - 4 <= x1
}

/**
 * The x of a tick inside p's bar: between the staff's neighbouring onsets (any voice),
 * in proportion to time, as the playback cursor; the bar's end closes the grid.
 */
export const timeX = (line: Placed[], p: Placed, tick: number) => {
  const at = new Map<number, number>()
  for (const q of line)
    if (q.stave === p.stave && !q.event.grace && q.ticks > 0 && q.ticks < q.barTicks)
      at.set(q.start, Math.min(at.get(q.start) ?? Infinity, q.note.getAbsoluteX()))
  at.set(p.start, p.note.getAbsoluteX())
  at.set(p.barTicks, p.stave.getX() + p.stave.getWidth())
  const grid = [...at.entries()].filter(([t]) => t >= p.start).sort((a, b) => a[0] - b[0])
  for (let i = 0; i < grid.length - 1; i++) {
    const [t0, x0] = grid[i]!,
      [t1, x1] = grid[i + 1]!
    if (tick < t1) return x0 + ((tick - t0) / (t1 - t0)) * (x1 - x0)
  }
  return grid.at(-1)![1]
}

/** What a note without words takes in a bar at the least: its notehead and some space. */
const NOTE_ROOM = 24

/**
 * Keeps room for a bar's syllables beside their noteheads (Lyrics on the score): VexFlow's
 * formatter never sets notes closer than their modifiers' widths, so the widths take the
 * syllables' room once the real modifiers (accidentals, dots, marks) have been placed. A
 * bar too narrow for its syllables even alone on a system (`width`, its notes' room) gets
 * the room scaled down, so the notes stay inside it and only the words may touch. Voices
 * and staves share the bar's beats: a beat needs its widest syllable's room once.
 */
export function reserveLyricRooms(
  voices: { notes: StaveNote[]; rooms: { left: number; right: number }[]; starts: number[] }[],
  width: number,
): void {
  // the widest room at each beat with words, and a notehead's room for each other beat of
  // any voice (a faster voice without words needs its columns too)
  const widest = new Map<number, number>()
  const bare = new Set<number>()
  for (const { rooms, starts } of voices) {
    rooms.forEach((r, i) => {
      const at = beatKey(starts[i]!)
      if (r.left) widest.set(at, Math.max(widest.get(at) ?? 0, r.left + r.right))
      else bare.add(at)
    })
  }
  for (const at of widest.keys()) bare.delete(at)
  const words = [...widest.values()].reduce((sum, w) => sum + w, 0)
  if (!words) return
  // VexFlow pads every beat's column on both sides (TickContext padding 1)
  const heads = NOTE_ROOM * (1 + bare.size) + 2 * widest.size
  const fit = Math.max(0, Math.min(1, (width - heads) / words))
  for (const { notes, rooms } of voices) reserve(notes, rooms, fit)
}

function reserve(notes: StaveNote[], rooms: { left: number; right: number }[], fit: number) {
  notes.forEach((note, i) => {
    const room = rooms[i]!
    if (!room.left) return
    const preFormat = note.preFormat.bind(note)
    note.preFormat = () => {
      preFormat()
      const context = note.getModifierContext()
      if (!context) return
      const state = context.getState()
      const half = note.getGlyphWidth() / 2
      state.leftShift = Math.max(state.leftShift, room.left * fit - half)
      state.rightShift = Math.max(state.rightShift, room.right * fit - half)
      // the context's width is the sum of both, read as part of the note's width
      ;(context as unknown as { width: number }).width = state.leftShift + state.rightShift
    }
  })
}
