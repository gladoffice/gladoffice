// SPDX-License-Identifier: Apache-2.0
/** Bars flow into systems; every bar carries its own notation context. */
import {
  barEvents,
  TICKS_PER_QUARTER,
  parseKey,
  sectionContexts,
  notesTracks,
  type Bar,
  type ChordSlot,
  type MusicDoc,
  type Section,
  type TimeSig,
} from '@gladoffice/music-core'
import type { BarSpec, DrawnBar, StaffSpec, SystemSpec } from './notation'
import {
  drumStroke,
  fromNote,
  isDrumPreset,
  ottavaBar,
  slurStep,
  staffVoices,
  timeOrder,
  timeStaff,
  trillOut,
  type Clef,
  type StaffEvent,
} from './staff-events'

export const MARGIN = 16
const CLEF_KEY = 44
const ACCIDENTAL = 11
const TIME = 28
const SPACE: Record<number, number> = { 64: 20, 32: 22, 16: 24, 8: 28, 4: 36, 2: 46, 1: 56 }
export type BarMarks = Omit<Bar, 'notes' | 'patterns' | 'chords' | 'key' | 'timeSig' | 'partial'>
export interface RampSpan {
  text: 'rit.' | 'accel.'
  first: boolean
  last: boolean
}
export interface FlowBar {
  section: string
  sectionName: string
  sectionStart: boolean
  bar: number
  events: StaffEvent[][]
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
}
export type LaidBar = FlowBar
export interface LaidSystem {
  spec: SystemSpec
  bars: LaidBar[]
  key: string
}

/** Source notation, independent of repeat expansion. Each section resets its context. */
export function sectionNotation(doc: MusicDoc, section: Section) {
  const contexts = sectionContexts(doc, section)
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
      const ticks = contexts
        .slice(i, Math.min(contexts.length, i + bar.ramp.bars))
        .reduce((sum, c) => sum + c.ticks, 0)
      active = { from: bpm, to: bar.ramp.bpm, start: beat, end: beat + ticks }
    }
    beat += contexts[i]!.ticks
    const {
      notes: _notes,
      patterns: _patterns,
      chords: _chords,
      key: _key,
      timeSig: _time,
      partial,
      ...marks
    } = bar
    if (i === 0 && !marks.tempo) marks.tempo = doc.global.bpm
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

function natural(bar: FlowBar): number {
  const rhythm = Math.max(
    0,
    ...bar.events.map((events) =>
      Math.max(
        0,
        ...staffVoices(events).map((v) =>
          timeStaff(events, v).reduce(
            (sum, { event: e }) =>
              sum +
              SPACE[e.dur.base]! * (e.grace ? 0.65 : 1) * (e.dur.dots ? 1.15 : 1) +
              (e.pitches && e.pitches.length > 1 ? 6 : 0),
            0,
          ),
        ),
      ),
    ),
  )
  // A sparse long bar still occupies more rhythmic space than a pickup or a 3/4 bar.
  return 28 + Math.max(rhythm, (34 * bar.ticks) / TICKS_PER_QUARTER)
}

/** A notes track's staff events in one bar; a drum voice's notes become kit strokes. */
export function trackBarEvents(doc: MusicDoc, bar: Bar, track: string, ticks: number) {
  const events = barEvents(doc, bar, track, ticks).map(fromNote)
  const preset = doc.tracks.find((t) => t.id === track)?.instrument.preset
  return preset && isDrumPreset(preset) ? events.map(drumStroke(preset)) : events
}

/** A notes track's clef: percussion for a drum voice, else bass when most notes are low. */
export function clefFor(doc: MusicDoc, track: string): Clef {
  const preset = doc.tracks.find((t) => t.id === track)?.instrument.preset
  if (preset && isDrumPreset(preset)) return 'percussion'
  let low = 0,
    all = 0
  for (const section of doc.sections)
    for (const bar of section.bars)
      for (const e of bar.notes[track] ?? [])
        if (e.pitch !== null) {
          all++
          if (e.pitch < 60) low++
        }
  return all > 0 && low / all > 0.5 ? 'bass' : 'treble'
}

export function flowSystems(bars: FlowBar[], staves: StaffSpec[], width: number): LaidSystem[] {
  const usable = Math.max(160, Math.floor(width) - 2 * MARGIN)
  const keyAt = (b: FlowBar) => parseKey(b.key) ?? parseKey('C major')!
  const changedKey = (i: number) => i > 0 && bars[i]!.key !== bars[i - 1]!.key
  let shownTime = ''
  const timeChanges = bars.map((bar) => {
    if (bar.partial) return false
    const signature = bar.timeSig.join('/')
    const changed = signature !== shownTime
    shownTime = signature
    return changed
  })
  const changedTime = (i: number) => timeChanges[i]!
  const heading = (b: FlowBar, i: number, first: boolean) =>
    (first ? CLEF_KEY + Math.abs(keyAt(b).alteration) * ACCIDENTAL : 0) +
    (changedKey(i)
      ? 12 + (Math.abs(keyAt(b).alteration) + Math.abs(keyAt(bars[i - 1]!).alteration)) * ACCIDENTAL
      : 0) +
    (!b.partial && changedTime(i) ? TIME : 0) +
    (b.marks.repeatStart ? 16 : 0)
  const systems: FlowBar[][] = []
  let row: FlowBar[] = [],
    used = 0
  bars.forEach((bar, i) => {
    let need = natural(bar) + heading(bar, i, !row.length)
    if (row.length && used + need > usable) {
      systems.push(row)
      row = []
      used = 0
      need = natural(bar) + heading(bar, i, true)
    }
    used += need
    row.push(bar)
  })
  if (row.length) systems.push(row)
  const tieIn: NonNullable<StaffSpec['tieInVoices']>[] = staves.map(() => [])
  const hairpinIn: StaffSpec['hairpinIn'][] = staves.map(() => undefined)
  const hairpinTextIn: StaffSpec['hairpinTextIn'][] = staves.map(() => undefined)
  const slurIn: number[][] = staves.map(() => [])
  const ottavaIn: StaffSpec['ottavaIn'][] = staves.map(() => undefined)
  const trillIn: NonNullable<StaffSpec['trillIn']>[] = staves.map(() => [])
  return systems.map((row, s) => {
    const widths = row.map((b, i) => natural(b) + heading(b, bars.indexOf(b), i === 0))
    const total = widths.reduce((a, b) => a + b, 0)
    const scale = s === systems.length - 1 && total < usable * 0.7 ? 1 : usable / total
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
        time: !bar.partial && changedTime(index),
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
        tieIn: tieIn[k]!.includes(1),
        tieInVoices: [...tieIn[k]!],
        hairpinIn: hairpinIn[k],
        hairpinTextIn: hairpinTextIn[k],
        slurIn: [...slurIn[k]!],
        ottavaIn: ottavaIn[k],
        trillIn: [...trillIn[k]!],
      })),
    }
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
        for (const e of events) slurIn[k] = slurStep(slurIn[k]!, e)
        ottavaIn[k] = ottavaBar(events, ottavaIn[k]).out
        trillIn[k] = staffVoices(events).filter((v) => trillOut(events, v, trillIn[k]!.includes(v)))
      })
    return { spec, bars: row, key: JSON.stringify(spec) }
  })
}

export function layoutScore(doc: MusicDoc, width: number): LaidSystem[] {
  const tracks = notesTracks(doc)
  if (!tracks.length) return []
  const bars: FlowBar[] = doc.sections.flatMap((section) => {
    const contexts = sectionNotation(doc, section)
    return section.bars.map((bar, i) => ({
      ...contexts[i]!,
      section: section.id,
      sectionName: section.name,
      sectionStart: i === 0,
      bar: i + 1,
      events: tracks.map((t) => trackBarEvents(doc, bar, t.id, contexts[i]!.ticks)),
      chords: bar.chords ?? [],
    }))
  })
  return flowSystems(
    bars,
    tracks.map((t) => ({ track: t.id, clef: clefFor(doc, t.id), tieIn: false })),
    width,
  )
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
