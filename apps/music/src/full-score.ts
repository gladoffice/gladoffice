// SPDX-License-Identifier: Apache-2.0
/**
 * The full score (docs/spec/music.md, Full score): every track on a staff, bar by bar
 * along the form. Notes tracks as written; pad, arpeggio and bass from the arranger's
 * events; the drum tracks merged onto one percussion staff. Read-only.
 */
import {
  arrange,
  barEvents,
  fillTicks,
  TICKS_PER_QUARTER,
  type ArrangedEvent,
  type MusicDoc,
  type TimelineBar,
  type Track,
} from '@gladoffice/music-core'
import { clefFor, flowSystems, sectionNotation, type FlowBar, type LaidSystem } from './layout'
import type { StaffSpec } from './notation'
import { fromNote, type Clef, type StaffEvent } from './staff-events'

export interface FullStaff {
  /** the track's id; "drums" for the merged kit; a grand staff's lower half adds ":low" */
  id: string
  /** the track a click on the staff belongs to ("drums" for the kit) */
  track: string
  kind: 'notes' | 'auto' | 'drums'
  clef: Clef
  /** the staff's name: a track, or the kit; none on a grand staff's lower half */
  label: { track: string } | { drums: true } | null
  /** the staff's events per bar of the timeline */
  bars: StaffEvent[][]
}

export interface FullScore {
  bars: TimelineBar[]
  staves: FullStaff[]
}

/** Where each drum preset sits on a percussion staff (VexFlow keys). */
const KIT: Record<string, string> = { kick: 'f/4', snare: 'c/5', hat: 'g/5/x2' }
const OTHER_DRUM = 'e/5'
/** A drum stroke is written until the next one, at most a beat. */
const DRUM_MAX = TICKS_PER_QUARTER

interface Onset {
  start: number
  length: number
  pitches: number[]
  perc: string[]
}

/** Events in schema 2 ticks, simultaneous ones joined into one chord. */
function onsets(
  events: { start: number; length: number; pitches?: number[]; perc?: string[] }[],
): Onset[] {
  const byStart = new Map<number, Onset>()
  for (const e of events) {
    const start = Math.round(e.start)
    const found = byStart.get(start)
    if (found) {
      found.length = Math.min(found.length, e.length)
      found.pitches.push(...(e.pitches ?? []))
      found.perc.push(...(e.perc ?? []))
    } else
      byStart.set(start, {
        start,
        length: e.length,
        pitches: [...(e.pitches ?? [])],
        perc: [...(e.perc ?? [])],
      })
  }
  const list = [...byStart.values()].sort((a, b) => a.start - b.start)
  for (const o of list) {
    o.pitches = [...new Set(o.pitches)].sort((a, b) => a - b)
    o.perc = [...new Set(o.perc)].sort()
  }
  return list
}

/** A timeline of onsets cut into bars: gaps are rests, a note over a bar line is tied. */
function intoBars(list: Onset[], bars: TimelineBar[], drums: boolean): StaffEvent[][] {
  const last = bars.at(-1)
  const total = last ? (last.start + last.beats) * TICKS_PER_QUARTER : 0
  const notes = list.map((o, i) => {
    const next = list[i + 1]?.start ?? Infinity
    const end = drums
      ? Math.min(next, o.start + DRUM_MAX)
      : Math.min(next, o.start + Math.max(1, Math.round(o.length)))
    return { ...o, end: Math.min(end, total) }
  })
  const out: StaffEvent[][] = []
  let n = 0
  for (const bar of bars) {
    const from = Math.round(bar.start * TICKS_PER_QUARTER)
    const to = Math.round((bar.start + bar.beats) * TICKS_PER_QUARTER)
    const events: StaffEvent[] = []
    let at = from
    const rest = (ticks: number) => {
      for (const dur of fillTicks(ticks)) events.push({ pitches: null, dur })
    }
    while (n < notes.length && notes[n]!.end <= from) n++
    for (let i = n; i < notes.length && notes[i]!.start < to; i++) {
      const note = notes[i]!
      const start = Math.max(note.start, from)
      const end = Math.min(note.end, to)
      if (end <= start) continue
      if (start > at) rest(start - at)
      const pieces = fillTicks(end - start)
      const continues = note.end > to
      pieces.forEach((dur, k) => {
        const tied = k < pieces.length - 1 || continues
        events.push({
          pitches: note.pitches.length ? note.pitches : null,
          dur,
          ...(note.perc.length ? { perc: note.perc } : {}),
          ...(tied ? { tie: true as const } : {}),
        })
      })
      at = end
    }
    if (at < to) rest(to - at)
    out.push(events)
  }
  return out
}

const TICKS_PER_BEAT = TICKS_PER_QUARTER
const toTicks = (e: ArrangedEvent) => ({
  start: e.start * TICKS_PER_BEAT,
  length: e.dur * TICKS_PER_BEAT,
  pitches: e.pitches,
})

/** A staff's clef from its notes: bass when most are below middle C. */
function clefOf(bars: StaffEvent[][]): 'treble' | 'bass' {
  const pitches = bars.flat().flatMap((e) => e.pitches ?? [])
  if (!pitches.length) return 'treble'
  return pitches.filter((p) => p < 60).length / pitches.length > 0.5 ? 'bass' : 'treble'
}

/** Whether a part is too wide for one staff: a grand staff split at middle C. */
function needsGrandStaff(bars: StaffEvent[][]): boolean {
  const pitches = bars.flat().flatMap((e) => e.pitches ?? [])
  if (!pitches.length) return false
  const low = Math.min(...pitches)
  const high = Math.max(...pitches)
  return low < 55 && high > 64 && high - low > 24
}

/** One half of a grand staff: the notes at or above (or below) middle C, rests elsewhere. */
function half(bars: StaffEvent[][], upper: boolean): StaffEvent[][] {
  return bars.map((events) =>
    events.map((e) => {
      const pitches = e.pitches?.filter((p) => (upper ? p >= 60 : p < 60)) ?? []
      const { tie, ...rest } = e
      return pitches.length
        ? { ...rest, pitches, ...(tie ? { tie } : {}) }
        : { pitches: null, dur: e.dur }
    }),
  )
}

export function fullScore(doc: MusicDoc): FullScore {
  const arrangement = arrange(doc)
  const bars = arrangement.bars
  const staves: FullStaff[] = []
  const drums: { track: Track; events: ArrangedEvent[] }[] = []
  /** the kit's staff goes where the first drum track is */
  let drumsAt = -1
  for (const { track, events } of arrangement.tracks) {
    if (track.kind === 'notes') {
      staves.push({
        id: track.id,
        track: track.id,
        kind: 'notes',
        clef: clefFor(doc, track.id),
        label: { track: track.id },
        bars: bars.map((t) =>
          barEvents(doc, t.section.bars[t.bar - 1]!, track.id, t.beats * TICKS_PER_QUARTER).map(
            fromNote,
          ),
        ),
      })
      continue
    }
    if (track.role === 'drums') {
      if (drumsAt < 0) drumsAt = staves.length
      drums.push({ track, events })
      continue
    }
    const written = intoBars(onsets(events.map(toTicks)), bars, false)
    if (needsGrandStaff(written)) {
      staves.push(
        {
          id: track.id,
          track: track.id,
          kind: 'auto',
          clef: 'treble',
          label: { track: track.id },
          bars: half(written, true),
        },
        {
          id: `${track.id}:low`,
          track: track.id,
          kind: 'auto',
          clef: 'bass',
          label: null,
          bars: half(written, false),
        },
      )
    } else
      staves.push({
        id: track.id,
        track: track.id,
        kind: 'auto',
        clef: clefOf(written),
        label: { track: track.id },
        bars: written,
      })
  }
  if (drums.length) {
    const strokes = drums.flatMap(({ track, events }) =>
      events.map((e) => ({
        start: e.start * TICKS_PER_BEAT,
        length: e.dur * TICKS_PER_BEAT,
        perc: [KIT[track.instrument.preset] ?? OTHER_DRUM],
      })),
    )
    staves.splice(drumsAt, 0, {
      id: 'drums',
      track: 'drums',
      kind: 'drums',
      clef: 'percussion',
      label: { drums: true },
      bars: intoBars(onsets(strokes), bars, true),
    })
  }
  return { bars, staves }
}

/** The full score in systems `width` pixels wide (the page's content box). */
export function layoutFull(doc: MusicDoc, width: number): LaidSystem[] {
  const score = fullScore(doc)
  const contexts = new Map(doc.sections.map((s) => [s.id, sectionNotation(doc, s)]))
  const flow: FlowBar[] = score.bars.map((t, i) => ({
    ...contexts.get(t.section.id)![t.bar - 1]!,
    key: t.key,
    timeSig: t.timeSig,
    ticks: t.beats * TICKS_PER_QUARTER,
    marks: (({ tempo, tempoAt }) => ({ tempo, ...(tempoAt ? { tempoAt } : {}) }))(
      contexts.get(t.section.id)![t.bar - 1]!.marks,
    ),
    endingStart: false,
    endingEnd: false,
    repeatPass: Math.max(t.repeatPass, t.pass + 1),
    section: t.section.id,
    sectionName: t.section.name,
    sectionStart:
      i === 0 ||
      t.section.id !== score.bars[i - 1]!.section.id ||
      t.pass !== score.bars[i - 1]!.pass ||
      t.repeatPass !== score.bars[i - 1]!.repeatPass,
    bar: t.bar,
    events: score.staves.map((s) => s.bars[i]!),
    chords: t.section.bars[t.bar - 1]!.chords ?? [],
  }))
  const staves: StaffSpec[] = score.staves.map((s) => ({
    track: s.track,
    clef: s.clef,
    tieIn: false,
    ...(s.id !== s.track || s.kind === 'drums' ? { staff: s.id } : {}),
    ...(s.label === null ? { label: false } : {}),
    ...(s.id.endsWith(':low') ? { grandLower: true } : {}),
  }))
  return flowSystems(flow, staves, width)
}
