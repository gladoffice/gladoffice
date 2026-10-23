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
  type NoteEvent,
} from '@gladoffice/music-core'
import type { BarSpec, SystemSpec } from './notation'

export const MARGIN = 16
const CLEF_KEY = 44
const ACCIDENTAL = 11
const TIME = 28

/** Room an event needs, by its length. */
const SPACE: Record<number, number> = { 16: 24, 8: 28, 4: 36, 2: 46, 1: 56 }

export interface LaidBar {
  section: string
  sectionName: string
  /** the section's first bar */
  sectionStart: boolean
  bar: number
  events: NoteEvent[]
  chords: ChordSlot[]
}

export interface LaidSystem {
  spec: SystemSpec
  bars: LaidBar[]
  /** what the drawing depends on: equal keys draw the same */
  key: string
}

function natural(events: NoteEvent[]): number {
  return (
    28 + events.reduce((sum, e) => sum + (SPACE[e.dur.base] ?? 30) * (e.dur.dots ? 1.15 : 1), 0)
  )
}

/** The shown track's clef: bass when most of its notes are below middle C. */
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

export function layoutScore(doc: MusicDoc, track: string, width: number): LaidSystem[] {
  const key = parseKey(doc.global.key) ?? parseKey('C major')!
  const clef = clefFor(doc, track)
  const ticks = barTicks(doc.global.timeSig)
  const bars: LaidBar[] = doc.sections.flatMap((section) =>
    section.bars.map((bar, i) => ({
      section: section.id,
      sectionName: section.name,
      sectionStart: i === 0,
      bar: i + 1,
      events: barEvents(doc, bar, track),
      chords: bar.chords ?? [],
    })),
  )
  const usable = Math.max(240, width - 2 * MARGIN)
  const head = CLEF_KEY + Math.abs(key.alteration) * ACCIDENTAL
  const systems: LaidBar[][] = []
  let row: LaidBar[] = []
  let used = 0
  for (const bar of bars) {
    const need = natural(bar.events) + (row.length ? 0 : head + (systems.length ? 0 : TIME))
    if (row.length && used + need > usable) {
      systems.push(row)
      row = []
      used = 0
    }
    used += row.length ? need : natural(bar.events) + head + (systems.length ? 0 : TIME)
    row.push(bar)
  }
  if (row.length) systems.push(row)
  let tieIn = false
  return systems.map((row, s) => {
    const first = s === 0
    const widths = row.map((b, i) => natural(b.events) + (i ? 0 : head + (first ? TIME : 0)))
    const total = widths.reduce((a, b) => a + b, 0)
    // justify every system but a short last one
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
        time: first && i === 0,
        end: !next ? 'final' : next.sectionStart ? 'double' : 'single',
      }
      x += w
      return spec
    })
    const spec: SystemSpec = {
      width: Math.ceil(x + MARGIN),
      bars: specs,
      key,
      timeSig: doc.global.timeSig,
      clef,
      tieIn,
    }
    const lastEvent = row.at(-1)!.events.at(-1)
    tieIn = !!lastEvent?.tie
    return {
      spec,
      bars: row,
      key: JSON.stringify([spec, ticks, key.signature]),
    }
  })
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

export const eventStart = (events: NoteEvent[], index: number) =>
  events.slice(0, index).reduce((sum, e) => sum + durationTicks(e.dur), 0)
