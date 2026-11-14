// SPDX-License-Identifier: Apache-2.0
/**
 * Drawing the score with VexFlow (docs/spec/music.md, Editor and One score): one SVG per
 * system, one staff per track or part, with the positions our hit-testing, selection and
 * playback cursor need. Loaded on demand with VexFlow from `vexflow/core` only (no
 * bundled fonts) and the Bravura font, served from our own origin.
 */
import {
  Accidental,
  Annotation,
  Articulation,
  Fraction,
  GraceNote,
  GraceNoteGroup,
  Modifier,
  Ornament,
  PedalMarking,
  Repetition,
  StaveHairpin,
  Tuplet,
  Volta,
  BarlineType,
  Beam,
  Curve,
  Dot,
  Font,
  Formatter,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  StaveTie,
  Stroke,
  Tremolo,
  VexFlow,
  Voice,
} from 'vexflow/core'
import bravuraUrl from '@vexflow-fonts/bravura/bravura.woff2?url'
import {
  TICKS_PER_WHOLE,
  VOICE_NUMBERS,
  durationTicks,
  spell,
  type KeyInfo,
  type OrnamentType,
  type TimeSig,
  type VoiceNo,
  type WrittenAlter,
} from '@gladoffice/music-core'
import {
  hasTrillLine,
  isRest,
  OTTAVA_SHIFT,
  ottavaBar,
  staffVoices,
  timeStaff,
  type Clef,
  type OttavaLine,
  type StaffEvent,
} from './staff-events'

import type { BarMarks, RampSpan } from './layout'

export type { Clef } from './staff-events'

let fonts: Promise<void> | undefined

/** Bravura from our own origin; VexFlow never reaches its default host (jsDelivr). */
export function loadNotationFont(): Promise<void> {
  fonts ??= (async () => {
    // no font loading outside a browser (the CLI's jsdom): the score export outlines the
    // glyphs from the font's file itself, VexFlow only needs the family's name
    if (typeof FontFace === 'undefined') return void VexFlow.setFonts('Bravura')
    const own = new URL(bravuraUrl, document.baseURI)
    Font.HOST_URL = new URL('./', own).href
    await Font.load('Bravura', own.href)
    VexFlow.setFonts('Bravura')
  })()
  return fonts
}

export interface BarSpec {
  section: string
  /** 1-based bar of the section */
  bar: number
  /** the bar's events on each staff, in the order of `SystemSpec.staves` */
  events: StaffEvent[][]
  /** x and width in the system */
  x: number
  width: number
  clefAndKey: boolean
  time: boolean
  /** a double bar line after it (a section ends), a final one after the last bar */
  end: 'single' | 'double' | 'final'
  key?: KeyInfo
  previousKey?: string
  timeSig?: TimeSig
  ticks?: number
  partial?: boolean
  marks?: BarMarks
  ramp?: RampSpan
  endingStart?: boolean
  endingEnd?: boolean
}
export interface StaffSpec {
  /** the track a click on this staff belongs to ("drums" for the merged kit) */
  track: string
  clef: Clef
  /** the previous system's last note on this staff is tied into this one */
  tieIn: boolean
  tieInVoices?: VoiceNo[]
  hairpinIn?: 'cresc' | 'dim'
  /** the running hairpin is written as words: plain, or with a dashed line */
  hairpinTextIn?: 'plain' | 'dashes'
  /** slur numbers open at the system's start */
  slurIn?: number[]
  /** an ottava line running on into the system */
  ottavaIn?: OttavaLine
  /** voices whose trill line runs on into the system over a tie */
  trillIn?: VoiceNo[]
  /** the staff's own id when it is not the track's (the kit, a grand staff's lower half) */
  staff?: string
  /** false: no name at the system's start (a grand staff's lower half) */
  label?: false
  /** the lower half of a grand staff: braced to the staff above */
  grandLower?: true
  /** accompaniment: drawn in the lighter document ink */
  light?: true
}
export interface SystemSpec {
  width: number
  /**
   * Each stave's y and the system's height: the layout's spacing from the content
   * (layout.ts, staffSpacing) or print spacing (score-export.ts); without them, the fixed
   * STAVE_Y and STAFF_GAP
   */
  staffTops?: number[]
  height?: number
  bars: BarSpec[]
  key: KeyInfo
  timeSig: [number, number]
  staves: StaffSpec[]
}

export interface DrawnEvent {
  note: number
  voice: VoiceNo
  /** The event's start in schema 2 ticks from the bar's start. */
  start: number
  ticks: number
  /** notehead x and the box of the drawn note */
  x: number
  /** the notehead's centre x, where a syllable is centred (Lyrics entry) */
  mid: number
  box: { x: number; y: number; w: number; h: number }
  rest: boolean
  /** y of each notehead (a rest's glyph), in the order of the event's ascending pitches */
  heads: number[]
  /** the stem's x and its ends, when the note has one: a click there takes the whole chord */
  stem?: { x: number; top: number; bottom: number }
}
export interface DrawnStaff {
  track: string
  /** the staff's id: the track's, or StaffSpec.staff */
  staff: string
  clef: Clef
  /** y of the top and bottom staff lines */
  top: number
  bottom: number
  events: DrawnEvent[]
  /** where `drawLyrics` puts this staff's words: verse lines from `base`, the verses drawn */
  lyrics?: { base: number; line: number; size: number; verses: number[] }
}
export interface DrawnBar {
  section: string
  bar: number
  x: number
  width: number
  /** x where the notes start (after clef, key and time) */
  notesX: number
  ticks: number
  timeSig: TimeSig
  key: KeyInfo
  staves: DrawnStaff[]
}

/** Accompaniment notes: a lighter document ink, the same in both themes and in exports. */
const LIGHT_INK = '#5c5c5c'

/** The first stave's top in the system: room above for chord symbols and high notes. */
export const STAVE_Y = 144
/** From one staff's top to the next one's, with room for ledger lines between them. */
const STAFF_GAP = 152
/** Lyrics: the words' size, a verse's line height, and their baseline below the staff. */
const LYRIC_SIZE = 12
const LYRIC_LINE = 20
const LYRIC_GAP = 26
/** below the dynamics and hairpins a staff has, and below its pedal marks */
const LYRIC_BELOW_DYNAMICS = 50
const LYRIC_BELOW_PEDAL = 80
/** Below the last stave: low notes and their stems. */
const BELOW = 152

export const systemHeight = (staves: number) => STAVE_Y + (staves - 1) * STAFF_GAP + BELOW

/** A drawn mark's box, y down. */
interface Rect {
  x0: number
  x1: number
  y0: number
  y1: number
}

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
function stemOf(note: StaveNote): { x: number; top: number; bottom: number } {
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
    const arts = {
      staccato: '\ue4a2',
      accent: '\ue4a0',
      tenuto: '\ue4a4',
      fermata: '\ue4c0',
      staccatissimo: '\ue4a6',
      marcato: '\ue4ac',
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

/** Draw one system with one formatter for all voices on all staves. */
export function drawSystem(target: HTMLElement, spec: SystemSpec): DrawnBar[] {
  target.replaceChildren()
  const renderer = new Renderer(target as HTMLDivElement, Renderer.Backends.SVG)
  renderer.resize(spec.width, spec.height ?? systemHeight(spec.staves.length))
  const staffY = (s: number) => spec.staffTops?.[s] ?? STAVE_Y + s * STAFF_GAP
  const context = renderer.getContext()
  type Placed = {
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
  const lines: Placed[][] = spec.staves.map(() => [])
  const drawn: DrawnBar[] = []
  const group = (name: string, draw: () => void, data: Record<string, string> = {}) => {
    const g = context.openGroup(name) as SVGGElement | undefined
    for (const [k, v] of Object.entries(data)) g?.setAttribute(`data-${k}`, v)
    draw()
    context.closeGroup()
  }
  /** Marks above each staff, so later ones stack over earlier ones instead of colliding. */
  const above: Rect[][] = spec.staves.map(() => [])
  const ottava = spec.staves.map((staff) => staff.ottavaIn)
  const pairs: [Placed, Placed][] = []
  const firstStaves: Stave[] = []
  for (const bar of spec.bars) {
    const key = bar.key ?? spec.key,
      timeSig = bar.timeSig ?? spec.timeSig
    const barTicks = bar.ticks ?? (timeSig[0] * TICKS_PER_WHOLE) / timeSig[1]
    const signature = timeSig.join('/')
    const marks = bar.marks ?? {}
    const staves = spec.staves.map((staff, s) => {
      const stave = new Stave(bar.x, staffY(s), bar.width)
      if (bar.clefAndKey) stave.addClef(staff.clef)
      if (staff.clef !== 'percussion' && (bar.clefAndKey || bar.previousKey))
        stave.addKeySignature(key.signature, bar.previousKey)
      if (bar.time) stave.addTimeSignature(signature)
      if (marks.repeatStart) stave.setBegBarType(BarlineType.REPEAT_BEGIN)
      stave.setEndBarType(
        marks.repeatEnd
          ? BarlineType.REPEAT_END
          : bar.end === 'final'
            ? BarlineType.END
            : bar.end === 'double'
              ? BarlineType.DOUBLE
              : BarlineType.SINGLE,
      )
      if (s === 0) {
        if (marks.tempo) stave.setTempo({ duration: 'q', bpm: marks.tempo }, -54)
        if (marks.ending) {
          const type =
            bar.endingStart && bar.endingEnd
              ? Volta.type.BEGIN_END
              : bar.endingStart
                ? Volta.type.BEGIN
                : bar.endingEnd
                  ? Volta.type.END
                  : Volta.type.MID
          stave.setVoltaType(
            type,
            bar.endingStart ? marks.ending.map((n) => `${n}.`).join(' ') : '',
            -54,
          )
        }
        if (marks.segno) stave.setRepetitionType(Repetition.type.SEGNO_LEFT, -70)
        if (marks.coda) stave.setRepetitionType(Repetition.type.CODA_LEFT, -70)
      }
      return stave.setContext(context)
    })
    if (!firstStaves.length) firstStaves.push(...staves)
    const top = staves[0]!.getYForLine(0)
    const right = bar.x + bar.width
    if (marks.tempo) above[0]!.push({ x0: bar.x, x1: bar.x + 110, y0: top - 100, y1: top - 30 })
    if (marks.ending) above[0]!.push({ x0: bar.x, x1: right, y0: top - 134, y1: top - 30 })
    if (marks.segno || marks.coda)
      above[0]!.push({ x0: bar.x, x1: bar.x + 40, y0: top - 120, y1: top - 40 })
    if (bar.ramp) above[0]!.push({ x0: bar.x, x1: right, y0: staffY(0) - 22, y1: staffY(0) - 4 })
    const notesX = Math.max(...staves.map((stave) => stave.getNoteStartX()))
    for (const stave of staves) stave.setNoteStartX(notesX).draw()
    // Jump texts may coexist (D.S. al Fine, for example), so draw each explicitly.
    if (marks.jump || marks.fine || marks.toCoda)
      group('music-navigation', () => {
        const text = [
          marks.jump === 'dc' ? 'D.C.' : marks.jump === 'ds' ? 'D.S.' : '',
          marks.fine ? 'Fine' : '',
          marks.toCoda ? 'To Coda' : '',
        ]
          .filter(Boolean)
          .join(' · ')
        context
          .save()
          .setFont('serif', 12, 'bold')
          .fillText(
            text,
            Math.max(bar.x, bar.x + bar.width - context.measureText(text).width - 6),
            staffY(0) + 24,
          )
          .restore()
      })
    if (bar.ramp)
      group('music-ramp', () => {
        context.save().setFont('serif', 12, 'normal', 'italic')
        const y = staffY(0) - 9
        let from = bar.x + 6
        if (bar.ramp!.first) {
          context.fillText(bar.ramp!.text, from, y)
          from += context.measureText(bar.ramp!.text).width + 8
        }
        context
          .setLineDash([4, 3])
          .beginPath()
          .moveTo(from, y - 3)
          .lineTo(bar.x + bar.width - 5, y - 3)
          .stroke()
        context.restore()
      })
    if (staves.length > 1) {
      const top = staves[0]!,
        bottom = staves.at(-1)!
      if (bar.clefAndKey) {
        new StaveConnector(top, bottom).setType('bracket').setContext(context).draw()
        new StaveConnector(top, bottom).setType('singleLeft').setContext(context).draw()
        spec.staves.forEach((staff, s) => {
          if (staff.grandLower && s > 0)
            new StaveConnector(staves[s - 1]!, staves[s]!)
              .setType('brace')
              .setContext(context)
              .draw()
        })
      }
      new StaveConnector(top, bottom)
        .setType(
          marks.repeatEnd
            ? 'boldDoubleRight'
            : bar.end === 'final'
              ? 'boldDoubleRight'
              : bar.end === 'double'
                ? 'thinDouble'
                : 'singleRight',
        )
        .setContext(context)
        .draw()
    }
    const parts = spec.staves.map((staff, s) => {
      const lines8 = ottavaBar(bar.events[s]!, ottava[s])
      ottava[s] = lines8.out
      const multi = staffVoices(bar.events[s]!).length > 1
      const voices = staffVoices(bar.events[s]!).flatMap((v) => {
        const timed = timeStaff(bar.events[s]!, v)
        // A dangling grace is a check warning; it has no main note to attach to.
        while (timed.at(-1)?.event.grace) timed.pop()
        if (!timed.length) return []
        const notes = staveNotes(
          timed.map((t) => t.event),
          staff.clef,
          key,
          barTicks,
          bar.partial,
          staff.clef === 'percussion'
            ? []
            : timed.map((t) => {
                const line = lines8.at.get(t.event)
                return line ? OTTAVA_SHIFT[line] : 0
              }),
        )
        const placed = timed.map((t, i): Placed => ({
          ...t,
          note: notes[i]!,
          voice: v,
          stave: staves[s]!,
          barTicks,
          multi,
        }))
        const main = placed.filter((p) => !p.event.grace)
        let grace: StaveNote[] = []
        for (const p of placed) {
          p.note.setStave(staves[s]!)
          if (p.event.grace) grace.push(p.note)
          else if (grace.length) {
            p.note.addModifier(new GraceNoteGroup(grace).beamNotes(), 0)
            grace = []
          }
        }
        if (multi) for (const p of main) p.note.setStemDirection(v % 2 ? 1 : -1)
        // A two-note tremolo: both stems one way, strokes between them, its own beam.
        const own: [Placed, Placed][] = []
        main.forEach((p, i) => {
          if (p.event.trem?.pair && main[i + 1]) own.push([p, main[i + 1]!])
        })
        const paired = new Set(own.flat())
        for (const [a, b] of own) b.note.setStemDirection(a.note.getStemDirection())
        const tuplets = main
          .filter((p) => p.event.tuplet)
          .map((p) => {
            const members = main.filter((m) => timed[m.index]!.group === p.index).map((m) => m.note)
            const t = p.event.tuplet!
            return new Tuplet(members, {
              numNotes: t.n,
              notesOccupied: t.m,
              bracketed: true,
              ratioed: false,
              location: v % 2 ? Tuplet.LOCATION_TOP : Tuplet.LOCATION_BOTTOM,
            })
          })
        const voice = new Voice({ numBeats: barTicks, beatValue: TICKS_PER_WHOLE })
          .setMode(Voice.Mode.SOFT)
          .addTickables(main.map((p) => p.note))
        const beams = Beam.generateBeams(
          main.filter((p) => !paired.has(p)).map((p) => p.note),
          {
            groups: Beam.getDefaultBeamGroups(signature),
            maintainStemDirections: multi,
          },
        )
        for (const [a, b] of own)
          if (Number(a.note.getDuration()) >= 8 && Number(b.note.getDuration()) >= 8)
            beams.push(new Beam([a.note, b.note], !multi))
        pairs.push(...own)
        for (const tuplet of tuplets) tuplet.setBracketed(true)
        return [{ voice, placed, beams, tuplets, v }]
      })
      if (staff.clef !== 'percussion')
        Accidental.applyAccidentals(
          voices.map((v) => v.voice),
          key.signature,
        )
      return { voices }
    })
    const formatter = new Formatter()
    for (const part of parts)
      if (part.voices.length) formatter.joinVoices(part.voices.map((v) => v.voice))
    const allVoices = parts.flatMap((p) => p.voices.map((v) => v.voice))
    if (allVoices.length)
      formatter.format(allVoices, Math.max(10, staves[0]!.getNoteEndX() - notesX - 10))
    // VexFlow's collision formatter treats the third voice as the lower voice.
    // Restore our voice directions after it has placed the shared beat columns.
    for (const part of parts)
      if (part.voices.length > 1)
        for (const v of part.voices) {
          const direction = v.v % 2 ? 1 : -1
          for (const p of v.placed)
            if (!p.event.grace && p.note.getStemDirection() !== direction)
              p.note.setStemDirection(direction)
          // Setting a stem direction detaches its beam; keep the generated beam groups.
          for (const beam of v.beams)
            for (const note of beam.getNotes()) (note as StaveNote).setBeam(beam)
        }
    parts.forEach((part, s) => {
      const light = spec.staves[s]!.light
      if (light) {
        context.save()
        context.setFillStyle(LIGHT_INK)
        context.setStrokeStyle(LIGHT_INK)
      }
      const g = context.openGroup('music-staff') as SVGGElement | undefined
      if (light) g?.setAttribute('data-accompaniment', '')
      g?.setAttribute('data-track', spec.staves[s]!.track)
      g?.setAttribute('data-staff', spec.staves[s]!.staff ?? spec.staves[s]!.track)
      for (const v of part.voices) {
        const g = context.openGroup('music-voice') as SVGGElement | undefined
        g?.setAttribute('data-voice', String(v.v))
        v.voice.draw(context, staves[s]!)
        // Drawn apart from the note so its box (hit-testing) stays the note's own.
        for (const p of v.placed)
          if (p.event.trem && !p.event.trem.pair && !isRest(p.event))
            new Tremolo(p.event.trem.marks).setNote(p.note).setIndex(0).setContext(context).draw()
        for (const beam of v.beams) beam.setContext(context).draw()
        for (const tuplet of v.tuplets) tuplet.setContext(context).draw()
        context.closeGroup()
        lines[s]!.push(...v.placed)
      }
      context.closeGroup()
      if (light) context.restore()
    })
    drawn.push({
      section: bar.section,
      bar: bar.bar,
      x: bar.x,
      width: bar.width,
      notesX,
      ticks: barTicks,
      timeSig,
      key,
      staves: parts.map((part, s) => {
        const staff = spec.staves[s]!
        return {
          track: staff.track,
          staff: staff.staff ?? staff.track,
          clef: staff.clef,
          top: staves[s]!.getYForLine(0),
          bottom: staves[s]!.getYForLine(4),
          events: part.voices.flatMap((v) =>
            v.placed.map((p) => {
              const box = p.note.getBoundingBox()
              return {
                note: p.index + 1,
                voice: v.v,
                start: p.start,
                ticks: p.ticks,
                x: p.note.getAbsoluteX(),
                mid: (p.note.getNoteHeadBeginX() + p.note.getNoteHeadEndX()) / 2,
                box: { x: box.getX(), y: box.getY(), w: box.getW(), h: box.getH() },
                rest: isRest(p.event),
                heads: p.note.getYs(),
                ...(!isRest(p.event) && p.note.hasStem() ? { stem: stemOf(p.note) } : {}),
              }
            }),
          ),
        }
      }),
    })
  }
  // Ties stay within a voice and join the matching pitches of successive chords.
  const drawTie = (first?: Placed, last?: Placed) => {
    const pitches =
      first?.event.perc ?? first?.event.pitches ?? last?.event.perc ?? last?.event.pitches ?? []
    const next = last?.event.perc ?? last?.event.pitches ?? []
    const only = Array.isArray(first?.event.tie) ? first.event.tie : undefined
    const indexes = pitches
      .map((pitch, i) => ({
        first: i,
        last: last ? (next as (string | number)[]).indexOf(pitch) : i,
      }))
      .filter((p) => (!last || p.last >= 0) && (!only || only.includes(pitches[p.first] as number)))
    if (!indexes.length) return
    new StaveTie({
      firstNote: first?.note ?? null,
      lastNote: last?.note ?? null,
      firstIndexes: indexes.map((p) => p.first),
      lastIndexes: indexes.map((p) => p.last),
    })
      .setContext(context)
      .draw()
  }
  const lastBar = spec.bars.at(-1)
  /** where continued marks start and end at the system's edges */
  const systemStart = drawn[0]?.notesX ?? 0
  const systemEnd = lastBar ? lastBar.x + lastBar.width - 4 : 0
  const topLine = (s: number) => firstStaves[s]?.getYForLine(0) ?? staffY(s)
  const bottomLine = (s: number) => firstStaves[s]?.getYForLine(4) ?? topLine(s) + 40
  const near = (p: Placed, x0: number, x1: number) => {
    const x = p.note.getAbsoluteX()
    return x + 14 >= x0 && x - 4 <= x1
  }
  /** The baseline just above the staff and the notes (with their marks) over x0-x1. */
  const baseAt = (s: number, x0: number, x1: number) => {
    let y = topLine(s) - 10
    for (const p of lines[s] ?? [])
      if (near(p, x0, x1)) {
        // A note's box includes its grace group, which VexFlow may report far off the
        // staff; then the heads and the stem tip stand in for it, with room for marks.
        let top = p.note.getBoundingBox().getY()
        if (top < topLine(s) - 110) {
          const heads = Math.min(...p.note.getYs())
          const stem = p.note.hasStem() ? p.note.getStemExtents().topY : heads
          top = Math.min(heads, stem) - (p.event.orn || p.event.art?.length ? 22 : 12)
        }
        y = Math.min(y, top - 6 - (p.event.orn?.accUpper !== undefined ? 12 : 0))
      }
    return y
  }
  const belowAt = (s: number, x0: number, x1: number) => {
    let y = bottomLine(s) + 56
    for (const p of lines[s] ?? [])
      if (near(p, x0, x1)) {
        const box = p.note.getBoundingBox()
        y = Math.max(y, box.getY() + box.getH() + 16)
      }
    return y
  }
  /** The lowest baseline at or above `base` where a mark h high fits among the others. */
  const place = (s: number, x0: number, x1: number, h: number, base: number) => {
    let y = base
    for (;;) {
      const hit = above[s]!.find((r) => r.x0 < x1 && x0 < r.x1 && r.y0 < y && y - h < r.y1)
      if (!hit) break
      y = hit.y0 - 2
    }
    above[s]!.push({ x0, x1, y0: y - h, y1: y })
    return y
  }
  const textAbove = (
    s: number,
    name: string,
    text: string,
    x: number,
    style: 'normal' | 'italic' | 'boxed',
  ) => {
    // Imported words may be SMuFL glyphs (U+E000-U+F8FF): those are drawn in Bravura.
    const glyphs = /^[\ue000-\uf8ff\s]+$/u.test(text)
    const font = () =>
      glyphs
        ? context.setFont('Bravura', 20)
        : style === 'boxed'
          ? context.setFont('serif', 14, 'bold')
          : context.setFont('serif', 12, 'normal', style)
    context.save()
    font()
    const width = context.measureText(text).width
    context.restore()
    const boxed = style === 'boxed'
    const y = place(
      s,
      x - (boxed ? 4 : 0),
      x + width + (boxed ? 4 : 0),
      boxed ? 22 : 14,
      baseAt(s, x, x + width),
    )
    group(name, () => {
      context.save()
      if (boxed)
        context
          .beginPath()
          .moveTo(x - 4, y - 17)
          .lineTo(x + width + 4, y - 17)
          .lineTo(x + width + 4, y + 4)
          .lineTo(x - 4, y + 4)
          .closePath()
          .stroke()
      font()
      context.fillText(text, x, y - (boxed ? 2 : 0))
      context.restore()
    })
  }
  /** Words below the staff for a hairpin, then a dashed line to its end. */
  const textHairpin = (
    at: Placed,
    text: string | undefined,
    from: Placed | undefined,
    lastX: number,
    dashes: boolean,
  ) =>
    group('music-hairpin-text', () => {
      // The wedge's centre line; beside a dynamic, that dynamic's baseline.
      let y = at.stave.getY() + at.stave.getHeight() + 29
      let x = from ? from.note.getAbsoluteX() : at.stave.getNoteStartX()
      context.save()
      if (from && text) {
        if (from.event.dyn) {
          const dyn = from.note.getModifiersByType('Annotation')[0]
          if (dyn) y = Math.max(y, dyn.getY())
          context.setFont('serif', 14, 'bold', 'italic')
          x += from.note.getGlyphWidth() / 2 + context.measureText(from.event.dyn).width / 2 + 5
        }
        context.setFont('serif', 12, 'normal', 'italic')
        const width = context.measureText(text).width
        // clear the stems and beams of low notes under the words
        for (const p of lines.flat())
          if (p.stave.getY() === at.stave.getY()) {
            const px = p.note.getAbsoluteX()
            if (px + 12 < x || px - 4 > x + width) continue
            const box = p.note.getBoundingBox()
            let bottom = box.getY() > at.stave.getY() - 200 ? box.getY() + box.getH() : 0
            // a beamed stem reaches past the note's own box
            if (p.note.hasStem()) {
              const stem = p.note.getStemExtents()
              bottom = Math.max(bottom, stem.topY, stem.baseY)
            }
            y = Math.max(y, bottom + 13)
          }
        context.fillText(text, x, y)
        x += width + 4
      }
      if (dashes && lastX > x + 4)
        context
          .setLineDash([4, 3])
          .beginPath()
          .moveTo(x, y - 4)
          .lineTo(lastX, y - 4)
          .stroke()
      context.restore()
    })
  /** Slurs: below stem-up notes, above stem-down (and mixed) ones, nested ones further out. */
  const drawSlurs = (s: number, pieces: { from?: Placed; to?: Placed }[]) => {
    const sideOf = (piece: { from?: Placed; to?: Placed }): 1 | -1 => {
      const ends = [piece.from, piece.to].filter((p): p is Placed => !!p)
      if (!ends.length) return -1
      // With several voices the first voice's slurs go above, the second's below.
      if (ends[0]!.multi) return ends[0]!.note.getStemDirection() === 1 ? -1 : 1
      return ends.every((p) => p.note.getStemDirection() === 1) ? 1 : -1
    }
    const stemSide = (p: Placed, dir: number) =>
      p.note.hasStem() && p.note.getStemDirection() === -dir
    const anchor = (p: Placed, dir: number) => {
      if (stemSide(p, dir))
        return { x: p.note.getStemX(), y: p.note.getStemExtents().topY + dir * 4 }
      const ys = p.note.getYs()
      return {
        x: p.note.getAbsoluteX() + p.note.getGlyphWidth() / 2,
        y: (dir > 0 ? Math.max(...ys) : Math.min(...ys)) + dir * (p.event.grace ? 5 : 7),
      }
    }
    const reach = (p: Placed, dir: number) => {
      const ys = p.note.getYs()
      let y = (dir > 0 ? Math.max(...ys) : Math.min(...ys)) + dir * 5
      if (stemSide(p, dir))
        y = dir * Math.max(dir * y, dir * (p.note.getStemExtents().topY + dir * 3))
      return y
    }
    const shapes = pieces.map((piece) => {
      const dir = sideOf(piece)
      const a = piece.from && anchor(piece.from, dir),
        b = piece.to && anchor(piece.to, dir)
      const edge = a?.y ?? b?.y ?? (dir < 0 ? topLine(s) - 12 : bottomLine(s) + 12)
      const start = a ?? { x: systemStart, y: edge }
      const end = b ?? { x: systemEnd, y: start.y }
      return { piece, dir, start, end, level: 0 }
    })
    const span = (shape: (typeof shapes)[number]) => shape.end.x - shape.start.x
    const bySpan = shapes.slice().sort((a, b) => span(a) - span(b))
    for (const shape of bySpan)
      for (const inner of bySpan)
        if (
          inner !== shape &&
          inner.dir === shape.dir &&
          span(inner) < span(shape) &&
          inner.start.x >= shape.start.x - 1 &&
          inner.end.x <= shape.end.x + 1
        )
          shape.level = Math.max(shape.level, inner.level + 1)
    for (const { piece, dir, start, end, level } of shapes) {
      const length = end.x - start.x
      if (length <= 2) continue
      const lift = level * 5
      const y0 = start.y + dir * lift,
        y1 = end.y + dir * lift
      let height = Math.min(22, Math.max(8, length * 0.08)) + level * 6
      const voices = [piece.from?.voice, piece.to?.voice].filter((v) => v !== undefined)
      for (const p of lines[s] ?? []) {
        if (p.event.grace || (voices.length && !voices.includes(p.voice))) continue
        const t = (p.note.getAbsoluteX() + p.note.getGlyphWidth() / 2 - start.x) / length
        if (t <= 0.02 || t >= 0.98) continue
        const need = (reach(p, dir) - (y0 + (y1 - y0) * t)) * dir
        const at = Math.min(0.85, Math.max(0.15, t))
        height = Math.max(height, need / (3 * at * (1 - at)) + level * 4)
      }
      const host = (piece.from ?? piece.to ?? lines[s]?.[0])?.note
      if (!host) continue
      const grace = !!(piece.from?.event.grace || piece.to?.event.grace)
      group(
        'music-slur',
        () =>
          new Curve(host, undefined, {
            thickness: grace ? 1.5 : 2,
            xShift: 0,
            yShift: 0,
            cps: [
              { x: 0, y: Math.min(60, height) },
              { x: 0, y: Math.min(60, height) },
            ],
          })
            .setContext(context)
            .renderCurve({ firstX: start.x, firstY: y0, lastX: end.x, lastY: y1, direction: dir }),
        {
          level: String(level),
          side: dir < 0 ? 'above' : 'below',
          ...(!piece.from || !piece.to
            ? { open: !piece.from && !piece.to ? 'both' : piece.from ? 'end' : 'start' }
            : {}),
        },
      )
    }
  }
  /** A trill's wavy line from its sign over the note's tie chain, continued at the edges. */
  const drawTrillLines = (s: number, line: Placed[]) => {
    const wavy = (x0: number, x1: number, y: number) => {
      if (x1 <= x0 + 4) return
      above[s]!.push({ x0, x1, y0: y - 5, y1: y + 5 })
      group('music-trill-line', () => {
        context.beginPath().moveTo(x0, y)
        for (let x = x0 + 1.5; x <= x1; x += 1.5)
          context.lineTo(x, y - 2.5 * Math.sin(((x - x0) / 6) * 2 * Math.PI))
        context.stroke()
      })
    }
    const incoming = spec.staves[s]!.trillIn ?? []
    for (const v of VOICE_NUMBERS) {
      const own = line.filter((p) => p.voice === v && !p.event.grace)
      if (!own.length) continue
      let run: { x: number; y: number } | undefined
      let tied = incoming.includes(v)
      if (tied)
        run = {
          x: systemStart,
          y: Math.min(topLine(s) - 12, baseAt(s, systemStart, systemStart + 20)),
        }
      for (const p of own) {
        if (run && (!tied || hasTrillLine(p.event))) {
          wavy(run.x, p.note.getAbsoluteX() - 6, run.y)
          run = undefined
        }
        if (hasTrillLine(p.event)) {
          const sign = p.note.getModifiersByType('Ornament')[0]
          run = sign
            ? { x: sign.getX() + sign.getWidth() + 2, y: sign.getY() - 4 }
            : { x: p.note.getAbsoluteX() + 12, y: topLine(s) - 12 }
        }
        tied = !!p.event.tie
      }
      const last = own.at(-1)!
      if (run)
        wavy(
          run.x,
          tied
            ? systemEnd
            : Math.min(systemEnd, last.note.getAbsoluteX() + last.note.getGlyphWidth() + 14),
          run.y,
        )
    }
  }
  /** An 8va/15ma bracket above (8vb/15mb below), its words only where it starts. */
  const drawOttava = (s: number, kind: OttavaLine, from?: Placed, to?: Placed) => {
    const below = kind === '8vb' || kind === '15mb'
    const x0 = from ? from.note.getAbsoluteX() - 2 : systemStart
    // A line that ends at the system's first note has nothing left to draw here.
    if (!from && to && to.note.getAbsoluteX() - 6 < x0 + 12) return
    const x1 = to ? Math.max(x0 + 12, to.note.getAbsoluteX() - 6) : systemEnd
    context.save().setFont('serif', 12, 'bold', 'italic')
    const width = from ? context.measureText(kind).width + 4 : 0
    context.restore()
    const y = below ? belowAt(s, x0, x1) : place(s, x0, x1, 16, baseAt(s, x0, x1))
    group('music-ottava', () => {
      context.save()
      if (from) context.setFont('serif', 12, 'bold', 'italic').fillText(kind, x0, y)
      const lineY = y - 5
      context
        .setLineDash([5, 4])
        .beginPath()
        .moveTo(x0 + width, lineY)
        .lineTo(x1, lineY)
      if (to) context.lineTo(x1, lineY + (below ? -10 : 10))
      context.stroke()
      context.restore()
    })
  }
  /** A two-note tremolo's strokes between the stems (between the heads without stems). */
  const drawTremoloPair = ([a, b]: [Placed, Placed]) =>
    group('music-tremolo', () => {
      const marks = a.event.trem!.marks
      const up = a.note.getStemDirection() === 1 ? 1 : -1
      const beams = Math.max(0, Math.log2(Number(a.note.getDuration()) || 4) - 2)
      let x0: number, x1: number, y0: number, y1: number, inset: number
      if (a.note.hasStem() && b.note.hasStem()) {
        x0 = a.note.getStemX() + (beams ? 0 : 4)
        x1 = b.note.getStemX() - (beams ? 0 : 4)
        y0 = a.note.getStemExtents().topY
        y1 = b.note.getStemExtents().topY
        inset = beams ? beams * 8 + 2 : 6
      } else {
        x0 = a.note.getAbsoluteX() + a.note.getGlyphWidth() + 4
        x1 = b.note.getAbsoluteX() - 4
        y0 = Math.min(...a.note.getYs()) - 8 - marks * 8
        y1 = Math.min(...b.note.getYs()) - 8 - marks * 8
        inset = 0
      }
      for (let k = 0; k < marks; k++) {
        const d = up * (inset + k * 8)
        context
          .beginPath()
          .moveTo(x0, y0 + d)
          .lineTo(x1, y1 + d)
          .lineTo(x1, y1 + d + 4)
          .lineTo(x0, y0 + d + 4)
          .closePath()
          .fill()
      }
    })
  /** A pedal mark under the staff: Ped., * or both (a change), at its anchor's x. */
  const pedalMark = (
    anchor: StaveNote | { getAbsoluteX(): number; checkStave(): Stave },
    pedal: 'down' | 'up' | 'change',
    data: Record<string, string> = {},
  ) =>
    group(
      'music-pedal',
      () =>
        new PedalMarking([anchor as StaveNote])
          .setCustomText(pedal === 'down' ? 'Ped.' : pedal === 'up' ? '*' : '* Ped.')
          .setLine(2)
          .setContext(context)
          .draw(),
      data,
    )
  /**
   * The x of a tick inside p's bar: between the staff's neighbouring onsets (any voice),
   * in proportion to time, as the playback cursor; the bar's end closes the grid.
   */
  const timeX = (line: Placed[], p: Placed, tick: number) => {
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
  /**
   * Lyrics under a staff (docs/spec/music.md, Lyrics and blended chords): one line per
   * verse, below the staff's lowest note and, when the staff has them, below its
   * dynamics, hairpins and pedal marks. Each syllable is centred on its notehead; a
   * hyphen joins a word's syllables, and an extended syllable draws its melisma line to
   * the last note before the verse's next syllable.
   */
  const drawLyrics = (s: number, ordered: Placed[]) => {
    const sung = ordered.filter((p) => p.event.lyric?.length && !isRest(p.event) && !p.event.grace)
    let base = bottomLine(s) + LYRIC_GAP
    for (const p of ordered) {
      const box = p.note.getBoundingBox()
      if (box) base = Math.max(base, box.getY() + box.getH() + LYRIC_SIZE)
    }
    if (ordered.some((p) => p.event.dyn || p.event.hairpin || p.event.hairpinText))
      base = Math.max(base, bottomLine(s) + LYRIC_BELOW_DYNAMICS)
    if (ordered.some((p) => p.event.pedal || p.event.pedalAt?.length))
      base = Math.max(base, bottomLine(s) + LYRIC_BELOW_PEDAL)
    const verses = [...new Set(sung.flatMap((p) => p.event.lyric!.map((l) => l.verse ?? 1)))].sort(
      (a, b) => a - b,
    )
    // the lyrics field writes at the line its verse is drawn on (Lyrics entry)
    for (const bar of drawn)
      if (bar.staves[s]) bar.staves[s].lyrics = { base, line: LYRIC_LINE, size: LYRIC_SIZE, verses }
    if (!sung.length) return
    const notes = ordered.filter((p) => !isRest(p.event) && !p.event.grace)
    const headEnd = (p: Placed) => p.note.getNoteHeadEndX()
    group('music-lyrics', () => {
      context.save().setFont('serif', LYRIC_SIZE)
      verses.forEach((verse, row) => {
        const y = base + row * LYRIC_LINE
        const syllables = sung.flatMap((p) =>
          p.event.lyric!.filter((l) => (l.verse ?? 1) === verse).map((lyric) => ({ p, lyric })),
        )
        syllables.forEach(({ p, lyric }, i) => {
          const next = syllables[i + 1]
          const width = context.measureText(lyric.text).width
          const centre = (p.note.getNoteHeadBeginX() + headEnd(p)) / 2
          const x0 = centre - width / 2
          context.fillText(lyric.text, x0, y)
          const end = x0 + width
          if (lyric.syllabic === 'begin' || lyric.syllabic === 'middle') {
            const nextStart = next
              ? (next.p.note.getNoteHeadBeginX() + headEnd(next.p)) / 2 -
                context.measureText(next.lyric.text).width / 2
              : end + 12
            const dash = context.measureText('-').width
            context.fillText('-', (end + nextStart - dash) / 2, y)
          } else if (lyric.extend) {
            const at = notes.indexOf(p)
            const stop = next ? notes.indexOf(next.p) : notes.length
            const last = notes.slice(at, stop).at(-1) ?? p
            const x1 = headEnd(last)
            if (x1 > end + 2)
              context
                .beginPath()
                .moveTo(end + 2, y)
                .lineTo(x1, y)
                .lineTo(x1, y + 1)
                .lineTo(end + 2, y + 1)
                .closePath()
                .fill()
          }
        })
      })
      context.restore()
    })
  }
  lines.forEach((line, s) => {
    for (const v of VOICE_NUMBERS) {
      const own = line.filter((p) => p.voice === v && !p.event.grace)
      const incoming = spec.staves[s]!.tieInVoices ?? (spec.staves[s]!.tieIn ? [1] : [])
      if (incoming.includes(v) && own[0] && !isRest(own[0].event)) drawTie(undefined, own[0])
      own.forEach((p, i) => {
        if (p.event.tie && !isRest(p.event)) drawTie(p, own[i + 1])
      })
    }
    // Slurs pair by number in written order across voices and bars; ends before starts.
    const placedOf = new Map(line.map((p) => [p.event, p]))
    const pieces: { from?: Placed; to?: Placed }[] = []
    const open = new Map<number, Placed | undefined>(
      (spec.staves[s]!.slurIn ?? []).map((n) => [n, undefined]),
    )
    for (const bar of spec.bars)
      for (const e of bar.events[s] ?? []) {
        const p = e.slur && placedOf.get(e)
        if (!p) continue
        for (const n of e.slur!.end ?? [])
          if (open.has(n)) {
            pieces.push({ from: open.get(n), to: p })
            open.delete(n)
          }
        for (const n of e.slur!.start ?? []) open.set(n, p)
      }
    for (const from of open.values()) pieces.push({ from })
    drawSlurs(s, pieces)
    // Hairpin endpoints follow time across all voices, with continuations at system edges.
    const ordered = line
      .slice()
      .sort((a, b) => a.stave.getX() - b.stave.getX() || a.start - b.start || a.voice - b.voice)
    let hairpin = spec.staves[s]!.hairpinIn
    let words = hairpin ? spec.staves[s]!.hairpinTextIn : undefined
    let opening: Placed | undefined
    const hair = (end?: Placed) => {
      const first = opening ?? ordered.find((p) => !p.event.grace),
        last = end ?? ordered.at(-1)
      if (!hairpin || !first || !last) return
      const lastX = end
        ? end.note.getAbsoluteX() - (end.event.dyn ? 10 : 0)
        : last.stave.getX() + last.stave.getWidth() - 5
      // A text crescendo: its words where it starts, then dashes to its end.
      if (words) {
        if (opening || words === 'dashes')
          textHairpin(first, opening?.event.hairpinText?.text, opening, lastX, words === 'dashes')
        return
      }
      const h = new StaveHairpin(
        { firstNote: first.note, lastNote: last.note },
        hairpin === 'cresc' ? StaveHairpin.type.CRESC : StaveHairpin.type.DECRESC,
      ).setContext(context)
      // VexFlow's draw requires notes at both ends. Its renderer accepts the real
      // system edge coordinates for the two continuation ends.
      group('music-hairpin', () =>
        h.renderHairpin({
          firstX: opening
            ? first.note.getAbsoluteX() + (first.event.dyn ? 12 : 0)
            : first.stave.getNoteStartX(),
          lastX,
          firstY: first.stave.getY() + first.stave.getHeight(),
          lastY: last.stave.getY() + last.stave.getHeight(),
          staffHeight: first.stave.getHeight(),
        }),
      )
    }
    for (const p of ordered) {
      if (p.event.dyn || p.event.hairpin) {
        if (hairpin) hair(p)
        hairpin = undefined
        words = undefined
        opening = undefined
      }
      if (p.event.hairpin === 'cresc' || p.event.hairpin === 'dim') {
        hairpin = p.event.hairpin
        words = p.event.hairpinText ? (p.event.hairpinText.dashes ? 'dashes' : 'plain') : undefined
        opening = p
      } else if (p.event.hairpinText) textHairpin(p, p.event.hairpinText.text, p, 0, false)
      if (p.event.pedal) pedalMark(p.note, p.event.pedal)
      for (const { at, pedal } of p.event.pedalAt ?? [])
        pedalMark(
          // A one-mark TEXT group reads only the anchor's x and stave.
          { getAbsoluteX: () => timeX(line, p, p.start + at), checkStave: () => p.stave },
          pedal,
          { at: String(at) },
        )
    }
    if (hairpin) hair()
    drawTrillLines(s, line)
    drawLyrics(s, ordered)
    // Ottava brackets from their start to the next end (or a new line) of the staff.
    let ottavaLine = spec.staves[s]!.ottavaIn
    let ottavaFrom: Placed | undefined
    for (const p of ordered)
      if (p.event.ottava) {
        if (ottavaLine) drawOttava(s, ottavaLine, ottavaFrom, p)
        ottavaLine = p.event.ottava === 'end' ? undefined : p.event.ottava
        ottavaFrom = p
      }
    if (ottavaLine) drawOttava(s, ottavaLine, ottavaFrom)
    for (const p of ordered) {
      const x = p.note.getAbsoluteX() - 2
      if (p.event.tech)
        textAbove(s, 'music-technique', p.event.tech === 'pizz' ? 'pizz.' : 'arco', x, 'normal')
      if (p.event.words?.length) textAbove(s, 'music-words', p.event.words.join(' '), x, 'italic')
      if (p.event.rehearsal) textAbove(s, 'music-rehearsal', p.event.rehearsal, x, 'boxed')
    }
  })
  for (const pair of pairs) drawTremoloPair(pair)
  // Mid-bar tempos above the first staff, at the first event at or after their tick.
  spec.bars.forEach((bar, b) => {
    for (const { at, bpm } of bar.marks?.tempoAt ?? []) {
      const events = (drawn[b]?.staves ?? [])
        .flatMap((staff) => staff.events)
        .filter((e) => e.ticks > 0 && e.start >= at)
      if (!events.length) continue
      const start = Math.min(...events.map((e) => e.start))
      const x = Math.min(...events.filter((e) => e.start === start).map((e) => e.x)) - 2
      const text = ` = ${bpm}`
      context.save().setFont('serif', 13, 'bold')
      const width = 12 + context.measureText(text).width
      context.restore()
      const y = place(0, x, x + width, 26, baseAt(0, x, x + width))
      group('music-tempo', () => {
        context.save().setFont('Bravura', 22).fillText('', x, y)
        context.setFont('serif', 13, 'bold').fillText(text, x + 12, y)
        context.restore()
      })
    }
  })
  return drawn
}
