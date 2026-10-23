// SPDX-License-Identifier: Apache-2.0
/**
 * Drawing the score with VexFlow (docs/spec/music.md, Editor and Full score): one SVG per
 * system, one staff per track or part, with the positions our hit-testing, selection and
 * playback cursor need. Loaded on demand with VexFlow from `vexflow/core` only (no
 * bundled fonts) and the Bravura font, served from our own origin.
 */
import {
  Accidental,
  BarlineType,
  Beam,
  Dot,
  Font,
  Formatter,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  StaveTie,
  VexFlow,
  Voice,
} from 'vexflow/core'
import bravuraUrl from '@vexflow-fonts/bravura/bravura.woff2?url'
import { TICKS_PER_WHOLE, durationTicks, spell, type KeyInfo } from '@gladoffice/music-core'
import { isRest, type Clef, type StaffEvent } from './staff-events'

export type { Clef } from './staff-events'

let fonts: Promise<void> | undefined

/** Bravura from our own origin; VexFlow never reaches its default host (jsDelivr). */
export function loadNotationFont(): Promise<void> {
  fonts ??= (async () => {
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
}
export interface StaffSpec {
  /** the track a click on this staff belongs to ("drums" for the merged kit) */
  track: string
  clef: Clef
  /** the previous system's last note on this staff is tied into this one */
  tieIn: boolean
  /** the staff's own id when it is not the track's (the kit, a grand staff's lower half) */
  staff?: string
  /** false: no name at the system's start (a grand staff's lower half) */
  label?: false
  /** the lower half of a grand staff: braced to the staff above */
  grandLower?: true
}
export interface SystemSpec {
  width: number
  bars: BarSpec[]
  key: KeyInfo
  timeSig: [number, number]
  staves: StaffSpec[]
}

export interface DrawnEvent {
  note: number
  /** the event's start, in 16ths from the bar's start */
  start: number
  ticks: number
  /** notehead x and the box of the drawn note */
  x: number
  box: { x: number; y: number; w: number; h: number }
  rest: boolean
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
}
export interface DrawnBar {
  section: string
  bar: number
  x: number
  width: number
  /** x where the notes start (after clef, key and time) */
  notesX: number
  staves: DrawnStaff[]
}

/** The first stave's top in the system: room above for chord symbols and high notes. */
export const STAVE_Y = 56
/** From one staff's top to the next one's, with room for ledger lines between them. */
export const STAFF_GAP = 112
/** Below the last stave: low notes and their stems. */
const BELOW = 120

export const systemHeight = (staves: number) => STAVE_Y + (staves - 1) * STAFF_GAP + BELOW

const DURATIONS: Record<number, string> = {
  1: 'w',
  2: 'h',
  4: 'q',
  8: '8',
  16: '16',
  32: '32',
}
/** Where a rest sits: a whole rest hangs from the fourth line, others centre on the third. */
const REST_KEYS: Record<Clef, { whole: string; other: string }> = {
  treble: { whole: 'd/5', other: 'b/4' },
  bass: { whole: 'f/3', other: 'd/3' },
  percussion: { whole: 'd/5', other: 'b/4' },
}

function keyOf(midi: number, key: KeyInfo): string {
  const s = spell(midi, key)
  const accidental = s.alt > 0 ? '#'.repeat(s.alt) : s.alt < 0 ? 'b'.repeat(-s.alt) : ''
  return `${'cdefgab'[s.letter]}${accidental}/${s.octave}`
}

/** One bar of one staff as VexFlow notes; a bar that is one rest is a whole-measure rest. */
export function staveNotes(
  events: StaffEvent[],
  clef: Clef,
  key: KeyInfo,
  barTicks: number,
): StaveNote[] {
  const fullRest =
    events.length === 1 && isRest(events[0]!) && durationTicks(events[0]!.dur) === barTicks
  // VexFlow draws a percussion staff's notes on treble-clef lines
  const lines = clef === 'percussion' ? 'treble' : clef
  return events.map((event) => {
    if (fullRest)
      return new StaveNote({
        keys: [REST_KEYS[clef].whole],
        duration: 'wr',
        clef: lines,
        alignCenter: true,
      })
    const rest = isRest(event)
    const base = DURATIONS[event.dur.base]!
    const keys = rest
      ? [event.dur.base === 1 ? REST_KEYS[clef].whole : REST_KEYS[clef].other]
      : event.perc?.length
        ? event.perc
        : event.pitches!.map((p) => keyOf(p, key))
    const note = new StaveNote({
      keys,
      duration: `${base}${rest ? 'r' : ''}`,
      dots: event.dur.dots ?? 0,
      clef: lines,
    })
    if (event.dur.dots) Dot.buildAndAttach([note], { all: true })
    return note
  })
}

/** Draw one system into `target` (replacing what it held); the bars' drawn positions. */
export function drawSystem(target: HTMLElement, spec: SystemSpec): DrawnBar[] {
  target.replaceChildren()
  const renderer = new Renderer(target as HTMLDivElement, Renderer.Backends.SVG)
  renderer.resize(spec.width, systemHeight(spec.staves.length))
  const context = renderer.getContext()
  const barTicks = (spec.timeSig[0] * TICKS_PER_WHOLE) / spec.timeSig[1]
  const signature = `${spec.timeSig[0]}/${spec.timeSig[1]}`
  const drawn: DrawnBar[] = []
  /** each staff's notes in system order, for the ties */
  const lines: { note: StaveNote; event: StaffEvent }[][] = spec.staves.map(() => [])
  for (const bar of spec.bars) {
    const staves = spec.staves.map((staff, s) => {
      const stave = new Stave(bar.x, STAVE_Y + s * STAFF_GAP, bar.width)
      if (bar.clefAndKey) {
        stave.addClef(staff.clef)
        if (staff.clef !== 'percussion') stave.addKeySignature(spec.key.signature)
      }
      if (bar.time) stave.addTimeSignature(signature)
      stave.setEndBarType(
        bar.end === 'final'
          ? BarlineType.END
          : bar.end === 'double'
            ? BarlineType.DOUBLE
            : BarlineType.SINGLE,
      )
      return stave.setContext(context)
    })
    // every staff's notes start at the same x, so the beats line up
    const notesX = Math.max(...staves.map((stave) => stave.getNoteStartX()))
    for (const stave of staves) stave.setNoteStartX(notesX).draw()
    if (staves.length > 1) {
      const top = staves[0]!
      const bottom = staves.at(-1)!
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
          bar.end === 'final'
            ? 'boldDoubleRight'
            : bar.end === 'double'
              ? 'thinDouble'
              : 'singleRight',
        )
        .setContext(context)
        .draw()
    }
    const parts = spec.staves.map((staff, s) => {
      const notes = staveNotes(bar.events[s]!, staff.clef, spec.key, barTicks)
      const voice = new Voice({ numBeats: spec.timeSig[0], beatValue: spec.timeSig[1] })
        .setMode(Voice.Mode.SOFT)
        .addTickables(notes)
      if (staff.clef !== 'percussion') Accidental.applyAccidentals([voice], spec.key.signature)
      const beams = Beam.generateBeams(notes, { groups: Beam.getDefaultBeamGroups(signature) })
      return { notes, voice, beams }
    })
    const formatter = new Formatter()
    for (const part of parts) formatter.joinVoices([part.voice])
    formatter.format(
      parts.map((p) => p.voice),
      Math.max(10, staves[0]!.getNoteEndX() - notesX - 10),
    )
    parts.forEach((part, s) => {
      // each staff in its own group, so tests and tools can tell the staves apart
      const group = context.openGroup('music-staff') as SVGGElement | undefined
      group?.setAttribute?.('data-track', spec.staves[s]!.track)
      group?.setAttribute?.('data-staff', spec.staves[s]!.staff ?? spec.staves[s]!.track)
      part.voice.draw(context, staves[s]!)
      for (const beam of part.beams) beam.setContext(context).draw()
      context.closeGroup()
      part.notes.forEach((note, i) => lines[s]!.push({ note, event: bar.events[s]![i]! }))
    })
    drawn.push({
      section: bar.section,
      bar: bar.bar,
      x: bar.x,
      width: bar.width,
      notesX,
      staves: parts.map((part, s) => {
        let start = 0
        const staff = spec.staves[s]!
        return {
          track: staff.track,
          staff: staff.staff ?? staff.track,
          clef: staff.clef,
          top: staves[s]!.getYForLine(0),
          bottom: staves[s]!.getYForLine(4),
          events: part.notes.map((note, i) => {
            const box = note.getBoundingBox()
            const ticks = durationTicks(bar.events[s]![i]!.dur)
            const out: DrawnEvent = {
              note: i + 1,
              start,
              ticks,
              x: note.getAbsoluteX(),
              box: { x: box.getX(), y: box.getY(), w: box.getW(), h: box.getH() },
              rest: isRest(bar.events[s]![i]!),
            }
            start += ticks
            return out
          }),
        }
      }),
    })
  }
  // ties: between notes of this system; out of its end and into its start, half ties
  const same = (a: StaffEvent, b: StaffEvent) =>
    JSON.stringify(a.perc ?? a.pitches) === JSON.stringify(b.perc ?? b.pitches)
  const tie = (count: number, first?: StaveNote, last?: StaveNote) => {
    const indexes = Array.from({ length: count }, (_, i) => i)
    new StaveTie({
      firstNote: first ?? null,
      lastNote: last ?? null,
      firstIndexes: indexes,
      lastIndexes: indexes,
    })
      .setContext(context)
      .draw()
  }
  const width = (e: StaffEvent) => e.perc?.length ?? e.pitches?.length ?? 0
  lines.forEach((line, s) => {
    const opening = line[0]
    if (spec.staves[s]!.tieIn && opening && !isRest(opening.event))
      tie(width(opening.event), undefined, opening.note)
    line.forEach(({ note, event }, i) => {
      if (!event.tie || isRest(event)) return
      const next = line[i + 1]
      if (!next) tie(width(event), note)
      else if (same(next.event, event)) tie(width(event), note, next.note)
    })
  })
  return drawn
}
