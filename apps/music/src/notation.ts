// SPDX-License-Identifier: Apache-2.0
/**
 * Drawing the score with VexFlow (docs/spec/music.md, Editor and Full score): one SVG per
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
  PedalMarking,
  Repetition,
  StaveHairpin,
  Tuplet,
  Volta,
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
import {
  TICKS_PER_WHOLE,
  durationTicks,
  spell,
  type KeyInfo,
  type TimeSig,
  type VoiceNo,
} from '@gladoffice/music-core'
import { isRest, staffVoices, timeStaff, type Clef, type StaffEvent } from './staff-events'

import type { BarMarks, RampSpan } from './layout'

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
  voice: VoiceNo
  /** The event's start in schema 2 ticks from the bar's start. */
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
  ticks: number
  timeSig: TimeSig
  key: KeyInfo
  staves: DrawnStaff[]
}

/** The first stave's top in the system: room above for chord symbols and high notes. */
export const STAVE_Y = 144
/** From one staff's top to the next one's, with room for ledger lines between them. */
export const STAFF_GAP = 152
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
  partial = false,
): StaveNote[] {
  const fullRest =
    !partial &&
    events.length === 1 &&
    isRest(events[0]!) &&
    durationTicks(events[0]!.dur) === barTicks
  const lines = clef === 'percussion' ? 'treble' : clef
  return events.map((event) => {
    const rest = isRest(event)
    const keys = fullRest
      ? [REST_KEYS[clef].whole]
      : rest
        ? [event.dur.base === 1 ? REST_KEYS[clef].whole : REST_KEYS[clef].other]
        : event.perc?.length
          ? event.perc
          : event.pitches!.map((p) => keyOf(p, key))
    const options = {
      autoStem: true,
      keys,
      duration: fullRest ? 'wr' : `${DURATIONS[event.dur.base]}${rest ? 'r' : ''}`,
      dots: fullRest ? 0 : (event.dur.dots ?? 0),
      clef: lines,
      alignCenter: fullRest,
      ...(fullRest ? { durationOverride: new Fraction(barTicks, TICKS_PER_WHOLE) } : {}),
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
    }
    for (const art of event.art ?? [])
      note.addModifier(new Articulation(arts[art]).setPosition(Modifier.Position.ABOVE), 0)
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
  renderer.resize(spec.width, systemHeight(spec.staves.length))
  const context = renderer.getContext()
  type Placed = {
    note: StaveNote
    event: StaffEvent
    start: number
    ticks: number
    index: number
    voice: VoiceNo
    stave: Stave
  }
  const lines: Placed[][] = spec.staves.map(() => [])
  const drawn: DrawnBar[] = []
  const group = (name: string, draw: () => void) => {
    context.openGroup(name)
    draw()
    context.closeGroup()
  }
  for (const bar of spec.bars) {
    const key = bar.key ?? spec.key,
      timeSig = bar.timeSig ?? spec.timeSig
    const barTicks = bar.ticks ?? (timeSig[0] * TICKS_PER_WHOLE) / timeSig[1]
    const signature = timeSig.join('/')
    const marks = bar.marks ?? {}
    const staves = spec.staves.map((staff, s) => {
      const stave = new Stave(bar.x, STAVE_Y + s * STAFF_GAP, bar.width)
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
            STAVE_Y + 24,
          )
          .restore()
      })
    if (bar.ramp)
      group('music-ramp', () => {
        context.save().setFont('serif', 12, 'normal', 'italic')
        const y = STAVE_Y - 9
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
        )
        const placed = timed.map((t, i): Placed => ({
          ...t,
          note: notes[i]!,
          voice: v,
          stave: staves[s]!,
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
        if (staffVoices(bar.events[s]!).length > 1)
          for (const p of main) p.note.setStemDirection(v % 2 ? 1 : -1)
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
          main.map((p) => p.note),
          {
            groups: Beam.getDefaultBeamGroups(signature),
            maintainStemDirections: staffVoices(bar.events[s]!).length > 1,
          },
        )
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
      const g = context.openGroup('music-staff') as SVGGElement | undefined
      g?.setAttribute('data-track', spec.staves[s]!.track)
      g?.setAttribute('data-staff', spec.staves[s]!.staff ?? spec.staves[s]!.track)
      for (const v of part.voices) {
        const g = context.openGroup('music-voice') as SVGGElement | undefined
        g?.setAttribute('data-voice', String(v.v))
        v.voice.draw(context, staves[s]!)
        for (const beam of v.beams) beam.setContext(context).draw()
        for (const tuplet of v.tuplets) tuplet.setContext(context).draw()
        context.closeGroup()
        lines[s]!.push(...v.placed)
      }
      context.closeGroup()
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
                box: { x: box.getX(), y: box.getY(), w: box.getW(), h: box.getH() },
                rest: isRest(p.event),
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
  lines.forEach((line, s) => {
    for (const v of [1, 2, 3, 4] as const) {
      const own = line.filter((p) => p.voice === v && !p.event.grace)
      const incoming = spec.staves[s]!.tieInVoices ?? (spec.staves[s]!.tieIn ? [1] : [])
      if (incoming.includes(v) && own[0] && !isRest(own[0].event)) drawTie(undefined, own[0])
      own.forEach((p, i) => {
        if (p.event.tie && !isRest(p.event)) drawTie(p, own[i + 1])
      })
    }
    // Hairpin endpoints follow time across all voices, with continuations at system edges.
    const ordered = line
      .slice()
      .sort((a, b) => a.stave.getX() - b.stave.getX() || a.start - b.start || a.voice - b.voice)
    let hairpin = spec.staves[s]!.hairpinIn
    let opening: Placed | undefined
    const hair = (end?: Placed) => {
      const first = opening ?? ordered.find((p) => !p.event.grace),
        last = end ?? ordered.at(-1)
      if (!hairpin || !first || !last) return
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
          lastX: end
            ? end.note.getAbsoluteX() - (end.event.dyn ? 10 : 0)
            : last.stave.getX() + last.stave.getWidth() - 5,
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
        opening = undefined
      }
      if (p.event.hairpin === 'cresc' || p.event.hairpin === 'dim') {
        hairpin = p.event.hairpin
        opening = p
      }
      if (p.event.pedal)
        group('music-pedal', () => {
          // A one-mark TEXT group anchors at the onset, including up and change.
          const down = p.event.pedal === 'down',
            up = p.event.pedal === 'up'
          const marker = new PedalMarking([p.note])
            .setCustomText(down ? 'Ped.' : up ? '*' : '* Ped.')
            .setLine(2)
            .setContext(context)
          marker.draw()
        })
    }
    if (hairpin) hair()
  })
  return drawn
}
