// SPDX-License-Identifier: Apache-2.0
/** Bars flow into systems; every bar carries its own notation context. */
import {
  barEvents,
  TICKS_PER_QUARTER,
  VOICE_NUMBERS,
  parseKey,
  sectionContexts,
  sectionTempo,
  shownLyrics,
  spell,
  trackClef,
  trackTranspose,
  writtenEvent,
  writtenKey,
  type Bar,
  type ChordSlot,
  type KeyInfo,
  type MusicDoc,
  type NoteEvent,
  type Section,
  type TabNote,
  type TimeSig,
} from '@gladoffice/music-core'
import type { BarSpec, DrawnBar, StaffSpec, SystemSpec } from './notation'
import { lyricRoom, settleLyrics } from './lyric-text'
import { pairSlurs, systemSlurs } from './slur-spans'
import {
  beatKey,
  CLEF_TOP,
  drumStroke,
  fromNote,
  isDrumPreset,
  isRest,
  lyricRows,
  OTTAVA_SHIFT,
  ottavaBar,
  overlaps,
  REST_CLEARANCE,
  REST_INK,
  staffVoices,
  timeOrder,
  timeStaff,
  trillOut,
  TAB_LINE,
  type Clef,
  type StaffEvent,
} from './staff-events'

export const MARGIN = 16
const CLEF_KEY = 44
const ACCIDENTAL = 11
/** a notehead and the least space around it */
const HEAD = 14
const TIME = 28
/** a small clef before the bar line, where the next bar changes it */
const END_CLEF = 24
const SPACE: Record<number, number> = { 64: 20, 32: 22, 16: 24, 8: 28, 4: 36, 2: 46, 1: 56 }
export type BarMarks = Omit<
  Bar,
  'notes' | 'patterns' | 'curves' | 'clefs' | 'chords' | 'key' | 'timeSig' | 'partial'
>
export interface RampSpan {
  text: 'rit.' | 'accel.'
  first: boolean
  last: boolean
  /** where in its first bar it starts, 0 to 1 (a ramp's `at`) */
  from?: number
}
export interface FlowBar {
  section: string
  sectionName: string
  sectionStart: boolean
  bar: number
  events: StaffEvent[][]
  /** each staff's clef here, in a score with clef changes */
  clefs?: Clef[]
  chords: ChordSlot[]
  key: string
  timeSig: TimeSig
  ticks: number
  partial?: number
  marks: BarMarks
  ramp?: RampSpan
  endingStart?: boolean
  endingEnd?: boolean
  repeatPass?: number
  /** what was worked out from its events, which an edit of other bars leaves as it is */
  kept?: KeptLayout
}
export interface KeptLayout {
  /** the bar's own width, and its events as JSON for the keys of its systems */
  own?: { room: number; text: string }
  /** the spacing of the system it starts, and what that was worked out from */
  spacing?: { from: string; is: ReturnType<typeof staffSpacing> }
}
export type LaidBar = FlowBar
export interface LaidSystem {
  spec: SystemSpec
  bars: LaidBar[]
  key: string
}

/** a tempo shown differs from the last one shown by at least this share (editor.md, Bar context) */
const TEMPO_CHANGE = 0.08

/**
 * The written tempos a player needs, as `bar:tick` keys (a bar's own tempo at tick 0): a
 * change of at least TEMPO_CHANGE that holds a bar or to the section's end, so the rubato
 * of an imported performance does not print a mark every beat. A ramp's target, once
 * playback reaches it (a written tempo cuts a ramp short), is the tempo a following mark is
 * measured against, so an "a tempo" after a rit. shows. `opening`: the section's first
 * written tempo at its start always shows, as the opening mark must match what plays.
 */
function shownTempos(
  doc: MusicDoc,
  section: Section,
  contexts: { ticks: number }[],
  opening: boolean,
) {
  const written: { key: string; tick: number; bpm: number; length: number }[] = []
  const reached: { tick: number; bpm: number }[] = []
  const pieces = sectionTempo(doc, section)
  let tick = 0
  section.bars.forEach((bar, i) => {
    const length = contexts[i]!.ticks
    if (bar.tempo) written.push({ key: `${i}:0`, tick, bpm: bar.tempo, length })
    for (const t of bar.tempoAt ?? [])
      written.push({ key: `${i}:${t.at}`, tick: tick + t.at, bpm: t.bpm, length })
    for (const p of pieces[i]!)
      if (p.reached)
        reached.push({ tick: tick + Math.round(p.until * TICKS_PER_QUARTER), bpm: p.to })
    tick += length
  })
  written.sort((a, b) => a.tick - b.tick)
  const shown = new Set<string>()
  let last = doc.global.bpm
  written.forEach((w, k) => {
    while (reached.length && reached[0]!.tick <= w.tick) last = reached.shift()!.bpm
    const next = written[k + 1]?.tick ?? Infinity
    if (
      (opening && w.tick === 0) ||
      (Math.abs(w.bpm - last) >= TEMPO_CHANGE * last && next - w.tick >= w.length)
    ) {
      shown.add(w.key)
      last = w.bpm
    }
  })
  return shown
}

/** Source notation, independent of repeat expansion. Each section resets its context. */
/** `tempo`: the opening tempo mark at each section's start (Tempo in the transport). */
export function sectionNotation(doc: MusicDoc, section: Section, tempo = false) {
  const contexts = sectionContexts(doc, section)
  const shown = shownTempos(doc, section, contexts, tempo)
  const ramps: (RampSpan | undefined)[] = []
  let bpm = doc.global.bpm
  let beat = 0
  let active: { from: number; to: number; start: number; end: number } | undefined
  return section.bars.map((bar, i) => {
    if (active)
      bpm =
        active.from +
        (active.to - active.from) * Math.min(1, (beat - active.start) / (active.end - active.start))
    if (bar.tempo) {
      bpm = bar.tempo
      active = undefined
    }
    if (bar.ramp) {
      let last = Math.min(section.bars.length - 1, i + bar.ramp.bars - 1)
      for (let j = i + 1; j <= last; j++)
        if (section.bars[j]!.tempo || section.bars[j]!.ramp) {
          last = j - 1
          break
        }
      const text = bar.ramp.bpm < bpm ? 'rit.' : 'accel.'
      for (let j = i; j <= last; j++) ramps[j] = { text, first: j === i, last: j === last }
      if (bar.ramp.at) ramps[i]!.from = bar.ramp.at / contexts[i]!.ticks
      const ticks = contexts
        .slice(i, Math.min(contexts.length, i + bar.ramp.bars))
        .reduce((sum, c) => sum + c.ticks, 0)
      active = { from: bpm, to: bar.ramp.bpm, start: beat + (bar.ramp.at ?? 0), end: beat + ticks }
    }
    beat += contexts[i]!.ticks
    const {
      notes: _notes,
      patterns: _patterns,
      curves: _curves,
      clefs: _clefs,
      chords: _chords,
      key: _key,
      timeSig: _time,
      partial,
      ...marks
    } = bar
    if (marks.tempo && !shown.has(`${i}:0`)) delete marks.tempo
    if (marks.tempoAt) marks.tempoAt = marks.tempoAt.filter((t) => shown.has(`${i}:${t.at}`))
    if (tempo && i === 0 && !marks.tempo) marks.tempo = doc.global.bpm
    const sameEnding = (other?: Bar) => JSON.stringify(other?.ending) === JSON.stringify(bar.ending)
    return {
      ...contexts[i]!,
      partial,
      marks,
      ramp: ramps[i],
      endingStart: !!bar.ending && !sameEnding(section.bars[i - 1]),
      endingEnd: !!bar.ending && !sameEnding(section.bars[i + 1]),
    }
  })
}

/** A note's own room in a bar: its rhythmic space, a chord's extra width. */
const noteSpace = (e: StaffEvent) =>
  SPACE[e.dur.base]! * (e.grace ? 0.65 : 1) * (e.dur.dots ? 1.15 : 1) +
  (e.pitches && e.pitches.length > 1 ? 6 : 0)

function natural(bar: FlowBar, staves: StaffSpec[]): number {
  const rhythm = Math.max(
    0,
    ...bar.events.map((events) =>
      Math.max(
        0,
        ...staffVoices(events).map((v) =>
          timeStaff(events, v).reduce((sum, { event: e }) => sum + noteSpace(e), 0),
        ),
      ),
    ),
  )
  // A sparse long bar still occupies more rhythmic space than a pickup or a 3/4 bar.
  return (
    28 +
    Math.max(rhythm, sungBeats(bar), signedBeats(bar, staves), (34 * bar.ticks) / TICKS_PER_QUARTER)
  )
}

/** The least room the bar's beats need for their noteheads and the accidentals beside them. */
function signedBeats(bar: FlowBar, staves: StaffSpec[]): number {
  const concert = parseKey(bar.key) ?? parseKey('C major')!
  const beats = new Map<string, number>()
  for (const [s, events] of bar.events.entries()) {
    const key = writtenKey(concert, staves[s]?.transpose)
    // the note each line and space holds in the bar, else the key's
    const held = new Map<string, string>()
    const signs = new Map<string, number>()
    timeOrder(events).forEach(({ event: e, start }, i) => {
      const at = `${beatKey(start)}/${e.grace ? i : ''}`
      let count = signs.get(at) ?? 0
      for (const p of e.perc ? [] : (e.pitches ?? [])) {
        const { letter, octave, alt } = spell(p, key, e.spelled)
        const name = 'CDEFGAB'[letter] + (alt < 0 ? 'b' : '#').repeat(Math.abs(alt))
        const place = `${letter}/${octave}`
        if ((held.get(place) ?? key.scale.find((n) => n[0] === name[0])) !== name) count++
        held.set(place, name)
      }
      signs.set(at, count)
      beats.set(at, Math.max(beats.get(at) ?? 0, HEAD + count * ACCIDENTAL))
    })
  }
  const needed = [...beats.values()].reduce((sum, w) => sum + w, 0)
  return needed > beats.size * HEAD ? needed : 0
}

/**
 * A bar with words (Lyrics on the score): staves and voices share its beats, so each beat
 * is as wide as its widest note or syllable there, counted once; 0 for a bar without words.
 */
function sungBeats(bar: FlowBar): number {
  const beats = new Map<string, number>()
  let words = false
  for (const events of bar.events)
    for (const v of staffVoices(events)) {
      const timed = timeStaff(events, v)
      const sung = timed.map(({ event: e }) => (isRest(e) || e.grace ? { lyric: undefined } : e))
      const room = sung.some((e) => e.lyric?.length) ? lyricRoom(sung) : []
      if (room.length) words = true
      const graces = new Map<number, number>()
      timed.forEach(({ event: e, start }, i) => {
        // grace notes have their own columns before their beat
        const at = beatKey(start)
        const g = e.grace ? (graces.get(at) ?? 0) + 1 : 0
        graces.set(at, g)
        const key = `${at}/${g}`
        const need = Math.max(noteSpace(e), (room[i]?.left ?? 0) + (room[i]?.right ?? 0))
        beats.set(key, Math.max(beats.get(key) ?? 0, need))
      })
    }
  return words ? [...beats.values()].reduce((sum, w) => sum + w, 0) : 0
}

/** A notes track's staff events in one bar; a drum voice's notes become kit strokes. */
export function trackBarEvents(
  doc: MusicDoc,
  bar: Bar,
  track: string,
  ticks: number,
  key: string,
  /** its tablature (`trackTab`) */
  tab?: Map<NoteEvent, TabNote[]>,
) {
  const transpose = trackTranspose(doc, track)
  const info = parseKey(key) ?? parseKey('C major')!
  const events = barEvents(doc, bar, track, ticks).map((note) => {
    const event = fromNote(writtenEvent(note, info, transpose))
    const on = tab?.get(note)
    if (on) {
      const pitches = on.map((n) => n.pitch).sort((a, b) => a - b)
      const struck = on.filter((n) => n.string && !n.tied)
      if (struck.length)
        event.frets = struck.map(({ string, fret, pitch }) => ({
          string,
          fret,
          pitch: pitches.indexOf(pitch),
        }))
    }
    // the score shows the default lyric version alone (format-ops.md, Lyric versions)
    if (!event.lyric) return event
    const { lyric: _, ...rest } = event
    const shown = shownLyrics(note, doc)
    return shown.length ? { ...rest, lyric: shown } : rest
  })
  const preset = doc.tracks.find((t) => t.id === track)?.instrument.preset
  return preset && isDrumPreset(preset) ? events.map(drumStroke(preset)) : events
}

/**
 * A notes track's clef (docs/spec/music/editor.md, Tracks in the panel › Clef): its own, else percussion for a
 * drum voice, bass when most notes are low or its instrument is, else treble.
 */
export const clefFor = (doc: MusicDoc, track: string): Clef => trackClef(doc, track)

/**
 * The last system keeps its natural width when it fills less than this share of the line
 * (the editor's score); printed scores (score-export.ts) fill it from `PRINT_FILL_LAST`.
 */
const FILL_LAST = 0.7
export const PRINT_FILL_LAST = 0.3

export function flowSystems(
  bars: FlowBar[],
  staves: StaffSpec[],
  width: number,
  fillLast = FILL_LAST,
  /** each staff's part: neighbouring staves of one part share their loose slur ends */
  parts: (string | undefined)[] = [],
): LaidSystem[] {
  const usable = Math.max(160, Math.floor(width) - 2 * MARGIN)
  // each voice's verses decide their syllables' drawn text across system breaks
  staves.forEach((_, s) => {
    if (!bars.some((bar) => bar.events[s]?.some((e) => e.lyric))) return
    for (const v of VOICE_NUMBERS)
      settleLyrics(
        bars.flatMap((bar) =>
          (bar.events[s] ?? []).some((e) => e.lyric && (e.voice ?? 1) === v)
            ? timeStaff(bar.events[s]!, v)
                .map((t) => t.event)
                .filter((e) => !isRest(e) && !e.grace)
            : [],
        ),
      )
  })
  const keyAt = (b: FlowBar) => parseKey(b.key) ?? parseKey('C major')!
  /** the most signs a staff's key signature has there */
  const signs = (b: FlowBar) =>
    Math.max(...staves.map((s) => Math.abs(writtenKey(keyAt(b), s.transpose).alteration)))
  const changedKey = (i: number) => i > 0 && bars[i]!.key !== bars[i - 1]!.key
  let shownTime = ''
  // the opening pickup carries the time signature, as printed scores do
  const timeChanges = bars.map((bar, i) => {
    if (bar.partial && i > 0) return false
    const signature = bar.timeSig.join('/')
    const changed = signature !== shownTime
    shownTime = signature
    return changed
  })
  const changedTime = (i: number) => timeChanges[i]!
  const endClefs = bars.map((bar, i) => {
    const next = bars[i + 1]?.clefs
    const small = next?.map((clef, k) => (clef === bar.clefs![k] ? undefined : clef))
    return small?.some(Boolean) ? small : undefined
  })
  const heading = (b: FlowBar, i: number, first: boolean) =>
    (endClefs[i] ? END_CLEF : 0) +
    (first ? CLEF_KEY + signs(b) * ACCIDENTAL : 0) +
    (changedKey(i) ? 12 + (signs(b) + signs(bars[i - 1]!)) * ACCIDENTAL : 0) +
    (changedTime(i) ? TIME : 0) +
    (b.marks.repeatStart ? 16 : 0)
  // words are as wide as their syllables are drawn, which other bars decide too (settleLyrics)
  const own = (bar: FlowBar) => {
    if (bar.kept?.own) return bar.kept.own
    const is = { room: natural(bar, staves), text: JSON.stringify(bar.events) }
    if (bar.kept && !bar.events.some((staff) => staff.some((e) => e.lyric))) bar.kept.own = is
    return is
  }
  const owns = new Map(bars.map((bar) => [bar, own(bar)]))
  const systems: FlowBar[][] = []
  let row: FlowBar[] = [],
    used = 0
  bars.forEach((bar, i) => {
    let need = owns.get(bar)!.room + heading(bar, i, !row.length)
    if (row.length && used + need > usable) {
      systems.push(row)
      row = []
      used = 0
      need = owns.get(bar)!.room + heading(bar, i, true)
    }
    used += need
    row.push(bar)
  })
  if (row.length) systems.push(row)
  const tieIn: NonNullable<StaffSpec['tieInVoices']>[] = staves.map(() => [])
  const hairpinIn: StaffSpec['hairpinIn'][] = staves.map(() => undefined)
  const hairpinTextIn: StaffSpec['hairpinTextIn'][] = staves.map(() => undefined)
  /** the slurs over each system */
  const slurs: ReturnType<typeof pairSlurs>[] = systems.map(() => [])
  const systemOf = systems.flatMap((row, s) => row.map(() => s))
  for (const pair of pairSlurs(
    bars,
    staves.map((_, k) => parts[k]),
  ))
    for (let s = systemOf[pair.from.bar]!; s <= systemOf[pair.to.bar]!; s++) slurs[s]!.push(pair)
  const ottavaIn: StaffSpec['ottavaIn'][] = staves.map(() => undefined)
  const trillIn: NonNullable<StaffSpec['trillIn']>[] = staves.map(() => [])
  return systems.map((row, s) => {
    const widths = row.map((b, i) => owns.get(b)!.room + heading(b, bars.indexOf(b), i === 0))
    const total = widths.reduce((a, b) => a + b, 0)
    const scale = s === systems.length - 1 && total < usable * fillLast ? 1 : usable / total
    let x = MARGIN
    const specs: BarSpec[] = row.map((bar, i) => {
      const index = bars.indexOf(bar),
        next = bars[index + 1],
        w = widths[i]! * scale
      const spec: BarSpec = {
        section: bar.section,
        bar: bar.bar,
        events: bar.events,
        x,
        width: w,
        clefAndKey: i === 0,
        ...(bar.clefs ? { clefs: bar.clefs } : {}),
        ...(endClefs[index] ? { endClefs: endClefs[index] } : {}),
        time: changedTime(index),
        key: keyAt(bar),
        previousKey: changedKey(index) ? keyAt(bars[index - 1]!).signature : undefined,
        timeSig: bar.timeSig,
        ticks: bar.ticks,
        partial: !!bar.partial,
        marks: bar.marks,
        ramp: bar.ramp,
        endingStart: bar.endingStart,
        endingEnd: bar.endingEnd,
        end: !next ? 'final' : next.sectionStart ? 'double' : 'single',
      }
      x += w
      return spec
    })
    const spec: SystemSpec = {
      width: Math.min(Math.floor(width), Math.ceil(x + MARGIN)),
      bars: specs,
      key: keyAt(row[0]!),
      timeSig: row[0]!.timeSig,
      staves: staves.map((staff, k) => ({
        ...staff,
        clef: row[0]!.clefs?.[k] ?? staff.clef,
        tieIn: tieIn[k]!.includes(1),
        tieInVoices: [...tieIn[k]!],
        hairpinIn: hairpinIn[k],
        hairpinTextIn: hairpinTextIn[k],
        ottavaIn: ottavaIn[k],
        trillIn: [...trillIn[k]!],
      })),
    }
    const first = bars.indexOf(row[0]!)
    const pieces = systemSlurs(slurs[s]!, first, first + row.length - 1)
    if (pieces.length) spec.slurs = pieces
    const chords = row.some((b) => b.chords.length > 0)
    const from = [
      chords,
      JSON.stringify({ ...spec, bars: specs.map((bar) => ({ ...bar, events: 0 })) }),
      ...row.map((bar) => owns.get(bar)!.text),
    ].join('')
    const kept = row[0]!.kept
    const spacing = kept?.spacing?.from === from ? kept.spacing.is : staffSpacing(spec, chords)
    if (kept) kept.spacing = { from, is: spacing }
    Object.assign(spec, spacing)
    for (const b of row)
      b.events.forEach((events, k) => {
        tieIn[k] = staffVoices(events).filter(
          (v) =>
            timeStaff(events, v)
              .filter((t) => !t.event.grace)
              .at(-1)?.event.tie,
        )
        for (const { event: e } of timeOrder(events)) {
          if (e.dyn || e.hairpin) {
            hairpinIn[k] = undefined
            hairpinTextIn[k] = undefined
          }
          if (e.hairpin === 'cresc' || e.hairpin === 'dim') {
            hairpinIn[k] = e.hairpin
            if (e.hairpinText) hairpinTextIn[k] = e.hairpinText.dashes ? 'dashes' : 'plain'
          }
        }
        ottavaIn[k] = ottavaBar(events, ottavaIn[k]).out
        trillIn[k] = staffVoices(events).filter((v) => trillOut(events, v, trillIn[k]!.includes(v)))
      })
    return { spec, bars: row, key: `${from}${JSON.stringify(spacing)}` }
  })
}

/**
 * Spacing from the content (docs/spec/music.md, Zoom and system spacing), in pixels from
 * a staff's top line (y down; its bottom line is at 40).
 */
/** VexFlow's four spaces from a stave's y to its top line */
const STAVE_HEAD = 40
const STAFF = 40
/** the section name, the loop band and the bar-number strip at the top of each system */
const HEADER = 48
/** room for two ledger lines above and below every staff, where the ghost note can go */
const LEDGER = 20
/** clear space between one staff's lowest mark and the next one's highest */
const CLEAR = 14
/** a staff's name above it in a multi-staff system (ScoreView: 28 px above its top line) */
const NAME = 28
/** the line the first staff's name takes above the chord symbols (ScoreView) */
export const NAME_LINE = 14
/** below the last staff */
const FOOT = 16
const STAFF_SPACE = STAFF / 4
/** VexFlow's names of the rests REST_INK measures, by `dur.base` */
const REST_NAMES: Record<number, string> = { 1: 'w', 2: 'h', 4: 'q' }
/** the stem from the farthest head: 3.5 spaces, longer with flags and beams */
const stemLength = (base: number) => (base >= 64 ? 52 : base >= 32 ? 45 : base >= 8 ? 38 : 35)

/** A head's y on the staff: half a space a diatonic step from the top line. */
function headY(clef: Clef, letter: number, octave: number): number {
  return (CLEF_TOP[clef] - (octave * 7 + letter)) * 5
}
const LETTERS = 'cdefgab'
function headYs(e: StaffEvent, clef: Clef, key: KeyInfo, shift: number): number[] {
  if (e.perc?.length)
    return e.perc.map((k) => {
      const [name = 'b', octave = '4'] = k.split('/')
      return headY('treble', Math.max(0, LETTERS.indexOf(name[0]!)), Number(octave))
    })
  return (e.pitches ?? []).map((p) => {
    const s = spell(p, key, e.spelled)
    return headY(clef, s.letter, s.octave + shift / 12)
  })
}

/** The room a staff needs above its top line and below its bottom line. */
function staffRoom(spec: SystemSpec, s: number) {
  let top = -LEDGER
  let bottom = STAFF + LEDGER
  let ottava = spec.staves[s]!.ottavaIn
  let words = 0
  let lyricBase = STAFF + 26
  /** the highest note or stem, without its marks */
  let notes = 0
  for (const bar of spec.bars) {
    const events = bar.events[s] ?? []
    const clef = bar.clefs?.[s] ?? spec.staves[s]!.clef
    const key = writtenKey(bar.key ?? spec.key, spec.staves[s]!.transpose)
    const lines = ottavaBar(events, ottava)
    ottava = lines.out
    const multi = staffVoices(events).length > 1
    const timed = multi ? timeOrder(events).filter((t) => !t.event.grace) : []
    const shift = (e: StaffEvent) => {
      const line = lines.at.get(e)
      return clef === 'percussion' || !line ? 0 : OTTAVA_SHIFT[line]
    }
    // a voice's rest moves clear of the other voices' heads and of the rests already placed
    // its way, higher voices first (notation-notes.ts, placeVoiceRests): its whole glyph,
    // rounded up a space, beyond them
    const placed: { rest: (typeof timed)[number]; far: number }[] = []
    for (const rest of timed.filter((t) => isRest(t.event)).sort((a, b) => b.voice - a.voice)) {
      const ink = REST_INK[REST_NAMES[rest.event.dur.base] ?? String(rest.event.dur.base)]
      if (!ink) continue
      const up = rest.voice % 2 === 1
      const edges = [
        ...timed
          .filter((t) => t.voice !== rest.voice && !isRest(t.event) && overlaps(t, rest))
          .flatMap((t) => headYs(t.event, clef, key, shift(t.event)).map((y) => y + (up ? -5 : 5))),
        ...placed
          .filter((p) => p.rest.voice % 2 === rest.voice % 2 && overlaps(p.rest, rest))
          .map((p) => p.far),
      ]
      const glyph = (REST_CLEARANCE + ink[0] + ink[1] + 1) * STAFF_SPACE
      // unmoved, a rest keeps its place on the middle line
      const far = !edges.length
        ? STAFF / 2 + (up ? -ink[1] : ink[0]) * STAFF_SPACE
        : up
          ? Math.min(...edges) - glyph
          : Math.max(...edges) + glyph
      placed.push({ rest, far })
      if (up) top = Math.min(top, far)
      else bottom = Math.max(bottom, far)
    }
    let barWords = 0
    for (const e of events) {
      const line = lines.at.get(e)
      if (line) {
        if (line === '8vb' || line === '15mb') bottom = Math.max(bottom, STAFF + 60)
        else top = Math.min(top, -36)
      }
      if (e.dyn || e.hairpin || e.hairpinText) lyricBase = Math.max(lyricBase, STAFF + 50)
      if (e.pedal || e.pedalAt?.length) lyricBase = Math.max(lyricBase, STAFF + 80)
      if (isRest(e)) continue
      const ys = headYs(e, clef, key, clef === 'percussion' || !line ? 0 : OTTAVA_SHIFT[line])
      if (!ys.length) continue
      const high = Math.min(...ys),
        low = Math.max(...ys)
      const stem = !e.grace && e.dur.base >= 2
      const up = multi ? (e.voice ?? 1) % 2 === 1 : (high + low) / 2 > STAFF / 2
      const length = stemLength(e.dur.base)
      let noteTop = stem && up ? high - length : high - 5
      let noteBottom = stem && !up ? low + length : low + 5
      if (e.tuplet) {
        if (up || !multi) noteTop -= 16
        else noteBottom += 16
      }
      // a slur above stem-down notes, below stem-up ones
      if (e.slur) {
        if (up && !multi) noteBottom = Math.max(noteBottom, low + 26)
        else noteTop = Math.min(noteTop, (stem && up ? high - length : high) - 26)
      }
      notes = Math.min(notes, noteTop)
      // a dynamic under the staff, its lowest head and a down stem (VexFlow's Annotation)
      if (e.dyn) {
        const base = Math.max(STAFF + 36, low + 29, stem && !up ? low + length + 19 : 0)
        noteBottom = Math.max(noteBottom, base + 5)
      }
      if (e.hairpin || e.hairpinText) noteBottom = Math.max(noteBottom, STAFF + 44)
      if (e.pedal || e.pedalAt?.length) noteBottom = Math.max(noteBottom, STAFF + 58)
      lyricBase = Math.max(lyricBase, noteBottom + 12)
      // marks on the note: articulations, then an ornament, over the note and its stem
      const arts = e.art?.length ?? 0
      let mark = noteTop - (arts ? 20 + 12 * (arts - 1) : 0)
      if (e.orn) mark -= 18 + (e.orn.accUpper !== undefined ? 12 : 0)
      // words above it (pizz./arco, expression text, a rehearsal mark), stacked
      let text = Math.min(-10, mark - 6)
      const texts = (e.tech ? 16 : 0) + (e.words?.length ? 16 : 0) + (e.rehearsal ? 24 : 0)
      if (texts) {
        text -= texts
        barWords++
      }
      top = Math.min(top, mark, texts ? text : mark)
      bottom = Math.max(bottom, noteBottom)
    }
    // marks of neighbouring notes stack when their words meet
    if (barWords > 1) words = Math.max(words, 16)
  }
  top -= words
  const rows = lyricRows(spec.bars.map((bar) => bar.events[s] ?? [])).length
  if (rows) bottom = Math.max(bottom, lyricBase + (rows - 1) * 20 + 5)
  return { above: -top, below: bottom - STAFF, notes: -notes }
}

/**
 * Each staff of a system as far from the next as its own content needs, estimated from
 * the data before drawing: the stave tops (`SystemSpec.staffTops`) and the height. The
 * first staff keeps room for the chord symbols (`chords`) and the bar marks over it, a
 * named staff of a multi-staff system for its name.
 */
export function staffSpacing(
  spec: SystemSpec,
  chords = false,
): { staffTops: number[]; height: number; tabs?: (number | undefined)[] } {
  const named = spec.staves.length > 1
  const rooms = spec.staves.map((staff, s) => {
    const room = staffRoom(spec, s)
    if (named && staff.label !== false) room.above = Math.max(room.above, NAME)
    return room
  })
  // the tablature under everything that stands below its staff
  const tabs = spec.staves.map((staff, s) => {
    if (!staff.tab) return undefined
    const down = STAFF + Math.max(36, rooms[s]!.below + CLEAR)
    rooms[s]!.below = down - STAFF + (staff.tab - 1) * TAB_LINE + TAB_LINE / 2
    return down
  })
  const first = rooms[0]
  if (!first) return { staffTops: [], height: HEADER }
  // the chord symbols stand over the staff and its highest note (ScoreView's chordTop)
  if (chords) first.above = Math.max(first.above, 36, first.notes + 26)
  // and the staff's name over them, on a line of its own
  if (chords && named && spec.staves[0]!.label !== false) first.above += NAME_LINE
  if (spec.bars.some((bar) => bar.marks?.tempoAt?.length)) first.above += 28
  for (const bar of spec.bars) {
    const marks = bar.marks ?? {}
    if (marks.ending) first.above = Math.max(first.above, 120)
    if (marks.segno || marks.coda) first.above = Math.max(first.above, 125)
    if (marks.tempo) first.above = Math.max(first.above, 100)
    if (marks.jump || marks.fine || marks.toCoda || bar.ramp)
      first.above = Math.max(first.above, 30)
  }
  const staffTops: number[] = []
  let line = HEADER + first.above
  rooms.forEach((room, s) => {
    if (s > 0) line += STAFF + Math.max(36, rooms[s - 1]!.below + room.above + CLEAR)
    staffTops.push(line - STAVE_HEAD)
  })
  return {
    staffTops,
    height: Math.ceil(line + STAFF + rooms.at(-1)!.below + FOOT),
    ...(tabs.some(Boolean) ? { tabs } : {}),
  }
}

/**
 * On a coarse pointer the bar-number strip grows to 44 px (music.css, from 22 px down to
 * 66 px): every system's top band grows with it, so the strip never covers the chord row.
 */
export const COARSE_HEADER = 20
/** The system with its staves `by` pixels lower and as much taller. */
export function lowerStaves(system: LaidSystem, by: number): LaidSystem {
  if (!by || !system.spec.staffTops) return system
  const spec = {
    ...system.spec,
    staffTops: system.spec.staffTops.map((top) => top + by),
    height: (system.spec.height ?? 0) + by,
  }
  return { ...system, spec, key: JSON.stringify(spec) }
}

/** Cursor grid in sounding schema 2 ticks, excluding grace notes and centred measure rests. */
function cursorGrid(bar: DrawnBar, barTicks: number): [number, number][] {
  const at = new Map<number, number>()
  for (const staff of bar.staves)
    for (const e of staff.events) {
      if (!e.ticks || (e.rest && e.ticks >= barTicks)) continue
      at.set(e.start, Math.min(at.get(e.start) ?? Infinity, e.x))
    }
  if (!at.has(0)) at.set(0, bar.notesX)
  at.set(barTicks, bar.x + bar.width)
  return [...at.entries()].sort((a, b) => a[0] - b[0])
}

/** The cursor's x at `tick` into the bar. */
export function cursorX(bar: DrawnBar, tick: number, barTicks: number): number {
  const grid = cursorGrid(bar, barTicks)
  for (let i = 0; i < grid.length - 1; i++) {
    const [t0, x0] = grid[i]!,
      [t1, x1] = grid[i + 1]!
    if (tick < t1) return x0 + ((Math.max(tick, t0) - t0) / (t1 - t0)) * (x1 - x0)
  }
  return bar.x + bar.width
}

/** The tick the cursor stands at for `x` in the bar: the inverse of `cursorX`. */
export function tickAtX(bar: DrawnBar, x: number, barTicks: number): number {
  const grid = cursorGrid(bar, barTicks)
  if (x <= grid[0]![1]) return 0
  for (let i = 0; i < grid.length - 1; i++) {
    const [t0, x0] = grid[i]!,
      [t1, x1] = grid[i + 1]!
    if (x < x1) return x1 > x0 ? t0 + ((x - x0) / (x1 - x0)) * (t1 - t0) : t0
  }
  return barTicks
}
