// SPDX-License-Identifier: Apache-2.0
/**
 * Drawing the score with VexFlow (docs/spec/music.md, Editor): one SVG per system, with
 * the positions our hit-testing, selection and playback cursor need. Loaded on demand
 * with VexFlow from `vexflow/core` only (no bundled fonts) and the Bravura font, served
 * from our own origin.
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
  StaveNote,
  StaveTie,
  VexFlow,
  Voice,
} from 'vexflow/core'
import bravuraUrl from '@vexflow-fonts/bravura/bravura.woff2?url'
import { durationTicks, spell, type KeyInfo, type NoteEvent } from '@gladoffice/music-core'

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
  events: NoteEvent[]
  /** x and width in the system */
  x: number
  width: number
  clefAndKey: boolean
  time: boolean
  /** a double bar line after it (a section ends), a final one after the last bar */
  end: 'single' | 'double' | 'final'
}
export interface SystemSpec {
  width: number
  bars: BarSpec[]
  key: KeyInfo
  timeSig: [number, number]
  clef: 'treble' | 'bass'
  /** the previous system's last note is tied into this one */
  tieIn: boolean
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
export interface DrawnBar {
  section: string
  bar: number
  x: number
  width: number
  /** x where the notes start (after clef, key and time) */
  notesX: number
  /** y of the top and bottom staff lines */
  top: number
  bottom: number
  events: DrawnEvent[]
}

/** The stave's top in the system: room above for chord symbols and high notes. */
export const STAVE_Y = 56
export const SYSTEM_HEIGHT = 176
const DURATIONS: Record<number, string> = { 1: 'w', 2: 'h', 4: 'q', 8: '8', 16: '16' }

function keyOf(midi: number, key: KeyInfo): string {
  const s = spell(midi, key)
  const accidental = s.alt > 0 ? '#'.repeat(s.alt) : s.alt < 0 ? 'b'.repeat(-s.alt) : ''
  return `${'cdefgab'[s.letter]}${accidental}/${s.octave}`
}

/** Draw one system into `target` (replacing what it held); the bars' drawn positions. */
export function drawSystem(target: HTMLElement, spec: SystemSpec): DrawnBar[] {
  target.replaceChildren()
  const renderer = new Renderer(target as HTMLDivElement, Renderer.Backends.SVG)
  renderer.resize(spec.width, SYSTEM_HEIGHT)
  const context = renderer.getContext()
  const barTicks = (spec.timeSig[0] * 16) / spec.timeSig[1]
  const drawn: DrawnBar[] = []
  const all: { note: StaveNote; event: NoteEvent }[] = []
  for (const bar of spec.bars) {
    const stave = new Stave(bar.x, STAVE_Y, bar.width)
    if (bar.clefAndKey) stave.addClef(spec.clef).addKeySignature(spec.key.signature)
    if (bar.time) stave.addTimeSignature(`${spec.timeSig[0]}/${spec.timeSig[1]}`)
    stave.setEndBarType(
      bar.end === 'final'
        ? BarlineType.END
        : bar.end === 'double'
          ? BarlineType.DOUBLE
          : BarlineType.SINGLE,
    )
    stave.setContext(context).draw()
    const fullRest =
      bar.events.length === 1 &&
      bar.events[0]!.pitch === null &&
      durationTicks(bar.events[0]!.dur) === barTicks
    const notes = bar.events.map((event) => {
      const rest = event.pitch === null
      const note = new StaveNote({
        keys: rest ? [spec.clef === 'bass' ? 'd/3' : 'b/4'] : [keyOf(event.pitch!, spec.key)],
        duration: fullRest ? 'wr' : `${DURATIONS[event.dur.base]}${rest ? 'r' : ''}`,
        dots: fullRest ? 0 : (event.dur.dots ?? 0),
        clef: spec.clef,
        alignCenter: fullRest,
      })
      if (event.dur.dots && !fullRest) Dot.buildAndAttach([note], { all: true })
      all.push({ note, event })
      return note
    })
    const voice = new Voice({ numBeats: spec.timeSig[0], beatValue: spec.timeSig[1] })
      .setMode(Voice.Mode.SOFT)
      .addTickables(notes)
    Accidental.applyAccidentals([voice], spec.key.signature)
    const beams = Beam.generateBeams(notes, {
      groups: Beam.getDefaultBeamGroups(`${spec.timeSig[0]}/${spec.timeSig[1]}`),
    })
    new Formatter().joinVoices([voice]).formatToStave([voice], stave)
    voice.draw(context, stave)
    for (const beam of beams) beam.setContext(context).draw()
    let start = 0
    drawn.push({
      section: bar.section,
      bar: bar.bar,
      x: bar.x,
      width: bar.width,
      notesX: stave.getNoteStartX(),
      top: stave.getYForLine(0),
      bottom: stave.getYForLine(4),
      events: notes.map((note, i) => {
        const box = note.getBoundingBox()
        const ticks = durationTicks(bar.events[i]!.dur)
        const out: DrawnEvent = {
          note: i + 1,
          start,
          ticks,
          x: note.getAbsoluteX(),
          box: { x: box.getX(), y: box.getY(), w: box.getW(), h: box.getH() },
          rest: bar.events[i]!.pitch === null,
        }
        start += ticks
        return out
      }),
    })
  }
  // ties: between notes of this system; out of its end and into its start, half ties
  const tie = (first?: StaveNote, last?: StaveNote) =>
    new StaveTie({
      firstNote: first ?? null,
      lastNote: last ?? null,
      firstIndexes: [0],
      lastIndexes: [0],
    })
      .setContext(context)
      .draw()
  if (spec.tieIn && all[0] && all[0].event.pitch !== null) tie(undefined, all[0].note)
  all.forEach(({ note, event }, i) => {
    if (!event.tie || event.pitch === null) return
    const next = all[i + 1]
    if (!next) tie(note)
    else if (next.event.pitch === event.pitch) tie(note, next.note)
  })
  return drawn
}
