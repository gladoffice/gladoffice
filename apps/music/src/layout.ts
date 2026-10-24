// SPDX-License-Identifier: Apache-2.0
/**
 * Score layout (docs/spec/music.md, Editor): bars flow into systems that fill the
 * width; each system is drawn on its own, so an edit redraws only the systems it touched.
 */
import {
  barEvents,
  barTicks,
  durationTicks,
  parseKey,
  type ChordSlot,
  type MusicDoc,
  notesTracks,
} from '@gladoffice/music-core'
import type { BarSpec, DrawnBar, StaffSpec, SystemSpec } from './notation'
import { fromNote, type StaffEvent } from './staff-events'

export const MARGIN = 16
const CLEF_KEY = 44
const ACCIDENTAL = 11
const TIME = 28

/** Room an event needs, by its length. */
const SPACE: Record<number, number> = { 16: 24, 8: 28, 4: 36, 2: 46, 1: 56 }

export interface FlowBar {
  section: string
  sectionName: string
  /** the section's first bar */
  sectionStart: boolean
  bar: number
  /** the bar's events on each staff, in the order of the staves */
  events: StaffEvent[][]
  chords: ChordSlot[]
}
/** a bar as laid out */
export type LaidBar = FlowBar

export interface LaidSystem {
  spec: SystemSpec
  bars: LaidBar[]
  /** what the drawing depends on: equal keys draw the same */
  key: string
}

function natural(events: StaffEvent[][]): number {
  return Math.max(
    ...events.map(
      (staff) =>
        28 +
        staff.reduce(
          (sum, e) =>
            sum +
            (SPACE[e.dur.base] ?? 30) * (e.dur.dots ? 1.15 : 1) +
            // a chord's accidentals and seconds take a little more room
            (e.pitches && e.pitches.length > 1 ? 6 : 0),
          0,
        ),
    ),
  )
}

/** A track's clef: bass when most of its notes are below middle C. */
export function clefFor(doc: MusicDoc, track: string): 'treble' | 'bass' {
  let low = 0
  let all = 0
  for (const section of doc.sections)
    for (const bar of section.bars)
      for (const e of bar.notes[track] ?? [])
        if (e.pitch !== null) {
          all++
          if (e.pitch < 60) low++
        }
  return all > 0 && low / all > 0.5 ? 'bass' : 'treble'
}

/**
 * Bars flowed into systems `width` pixels wide (the page's content box), justified; no
 * system is wider than `width`. Each staff's ties into the next system are carried.
 */
export function flowSystems(
  doc: MusicDoc,
  bars: FlowBar[],
  staves: StaffSpec[],
  width: number,
): LaidSystem[] {
  const key = parseKey(doc.global.key) ?? parseKey('C major')!
  const ticks = barTicks(doc.global.timeSig)
  const usable = Math.max(160, Math.floor(width) - 2 * MARGIN)
  // the clef, key signature and (on the first system) time signature before the notes
  const head = CLEF_KEY + Math.abs(key.alteration) * ACCIDENTAL
  const headOf = (system: number) => head + (system === 0 ? TIME : 0)
  const systems: FlowBar[][] = []
  let row: FlowBar[] = []
  let used = 0
  for (const bar of bars) {
    const need = natural(bar.events) + (row.length ? 0 : headOf(systems.length))
    if (row.length && used + need > usable) {
      systems.push(row)
      row = []
      used = 0
    }
    used += natural(bar.events) + (row.length ? 0 : headOf(systems.length))
    row.push(bar)
  }
  if (row.length) systems.push(row)
  const tieIn = staves.map(() => false)
  return systems.map((row, s) => {
    const widths = row.map((b, i) => natural(b.events) + (i ? 0 : headOf(s)))
    const total = widths.reduce((a, b) => a + b, 0)
    // justify every system but a short last one; never wider than the page
    const last = s === systems.length - 1
    const scale = last && total < usable * 0.7 ? 1 : usable / total
    let x = MARGIN
    const specs: BarSpec[] = row.map((bar, i) => {
      const w = widths[i]! * scale
      const index = bars.indexOf(bar)
      const next = bars[index + 1]
      const spec: BarSpec = {
        section: bar.section,
        bar: bar.bar,
        events: bar.events,
        x,
        width: w,
        clefAndKey: i === 0,
        time: s === 0 && i === 0,
        end: !next ? 'final' : next.sectionStart ? 'double' : 'single',
      }
      x += w
      return spec
    })
    const spec: SystemSpec = {
      width: Math.min(Math.floor(width), Math.ceil(x + MARGIN)),
      bars: specs,
      key,
      timeSig: doc.global.timeSig,
      staves: staves.map((staff, k) => ({ ...staff, tieIn: tieIn[k]! })),
    }
    row.at(-1)!.events.forEach((events, k) => (tieIn[k] = !!events.at(-1)?.tie))
    return { spec, bars: row, key: JSON.stringify([spec, ticks, key.signature]) }
  })
}

/** The melody score: one staff per notes track, in track order, as written. */
export function layoutScore(doc: MusicDoc, width: number): LaidSystem[] {
  const tracks = notesTracks(doc)
  if (!tracks.length) return []
  const bars: FlowBar[] = doc.sections.flatMap((section) =>
    section.bars.map((bar, i) => ({
      section: section.id,
      sectionName: section.name,
      sectionStart: i === 0,
      bar: i + 1,
      events: tracks.map((t) => barEvents(doc, bar, t.id).map(fromNote)),
      chords: bar.chords ?? [],
    })),
  )
  const staves = tracks.map((t) => ({ track: t.id, clef: clefFor(doc, t.id), tieIn: false }))
  return flowSystems(doc, bars, staves, width)
}

/**
 * Where the playback cursor is at `tick` (16ths) into a drawn bar. VexFlow lines the
 * staves' notes up by time, so every staff's note starts give the bar's time grid;
 * a whole-bar rest is drawn centred and says nothing about time, so it is left out.
 * Beat 1 of a bar with no other note is where the notes start; the bar line ends it.
 */
export function cursorX(bar: DrawnBar, tick: number, barTicks: number): number {
  const at = new Map<number, number>()
  for (const staff of bar.staves)
    for (const e of staff.events) {
      if (e.rest && e.ticks >= barTicks) continue
      at.set(e.start, Math.min(at.get(e.start) ?? Infinity, e.x))
    }
  if (!at.has(0)) at.set(0, bar.notesX)
  at.set(barTicks, bar.x + bar.width)
  const grid = [...at.entries()].sort((a, b) => a[0] - b[0])
  for (let i = 0; i < grid.length - 1; i++) {
    const [t0, x0] = grid[i]!
    const [t1, x1] = grid[i + 1]!
    if (tick < t1) return x0 + ((Math.max(tick, t0) - t0) / (t1 - t0)) * (x1 - x0)
  }
  return bar.x + bar.width
}

/** Where a beat of a bar is: between the drawn events, by their starts. */
export function xForTick(
  events: { start: number; ticks: number; x: number }[],
  tick: number,
  end: number,
): number {
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!
    if (tick < e.start + e.ticks) {
      const nextX = events[i + 1]?.x ?? end
      return e.x + ((tick - e.start) / e.ticks) * (nextX - e.x)
    }
  }
  return end
}

export const eventStart = (events: StaffEvent[], index: number) =>
  events.slice(0, index).reduce((sum, e) => sum + durationTicks(e.dur), 0)
