// SPDX-License-Identifier: Apache-2.0
/**
 * The one score (docs/spec/music.md, One score). `fullScore` puts every track on a staff
 * along the played timeline: notes tracks as written; pad, arpeggio and bass from the
 * arranger's events; the drum tracks merged onto one percussion staff. `layoutScore`
 * draws the form as written, each bar with its first pass's accompaniment.
 */
import {
  fillTicks,
  grandStaffParts,
  hasClefs,
  heldClefs,
  notesTracks,
  TICKS_PER_QUARTER,
  tabOf,
  trackTab,
  trackTranspose,
  type ArrangedEvent,
  type Bar,
  type MusicDoc,
  type TimelineBar,
  type Track,
} from '@gladoffice/music-core'
import {
  clefFor,
  flowSystems,
  sectionNotation,
  trackBarEvents,
  type FlowBar,
  type KeptLayout,
  type LaidSystem,
} from './layout'
import type { StaffSpec } from './notation'
import { arrangementOf } from './score-read'
import { kitKey, type Clef, type StaffEvent } from './staff-events'

interface FullStaff {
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

interface FullScore {
  bars: TimelineBar[]
  staves: FullStaff[]
}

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
  const arrangement = arrangementOf(doc)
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
          trackBarEvents(
            doc,
            t.section.bars[t.bar - 1]!,
            track.id,
            t.beats * TICKS_PER_QUARTER,
            t.key,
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
        perc: [kitKey(track.instrument.preset)],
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

/**
 * Each bar's events as its staves show them, and the setting they were read in. An edit keeps
 * the bars it does not change (format-ops.md, Op catalog), so only the others are read again.
 */
const shownBars = new WeakMap<Bar, { setting: string; events: StaffEvent[][]; kept: KeptLayout }>()

/** The rests of a bar the form never plays. */
const restBar = (ticks: number): StaffEvent[] =>
  fillTicks(ticks).map((dur) => ({ pitches: null, dur }))

/**
 * The score in systems `width` pixels wide (docs/spec/music.md, One score): the form as
 * written, each bar once; notes tracks as written and, with `accompaniment`, the auto
 * tracks from the arranger's events of the bar's first pass, in a lighter ink.
 */
export function layoutScore(
  doc: MusicDoc,
  width: number,
  accompaniment = true,
  tempo = false,
  fillLast?: number,
): LaidSystem[] {
  const hasAuto = accompaniment && doc.tracks.some((t) => t.kind === 'auto')
  const score = hasAuto ? fullScore(doc) : null
  const staves: FullStaff[] = score
    ? score.staves
    : notesTracks(doc).map((track) => ({
        id: track.id,
        track: track.id,
        kind: 'notes' as const,
        clef: clefFor(doc, track.id),
        label: { track: track.id },
        bars: [],
      }))
  if (!staves.length) return []
  /** each written bar's first pass in the timeline, -1 when the form never plays it */
  const passes = doc.sections.flatMap((section) =>
    section.bars.map(
      (_, i) => score?.bars.findIndex((t) => t.section.id === section.id && t.bar === i + 1) ?? -1,
    ),
  )
  const held = hasClefs(doc) && heldClefs(doc)
  const trackOf = (staff: FullStaff) =>
    staff.kind === 'notes' ? doc.tracks.find((t) => t.id === staff.track) : undefined
  const tabs = staves.map((staff) => trackTab(doc, trackOf(staff)))
  // the accompaniment comes from the whole song, a tablature's strings from the bars before
  const setting =
    score || tabs.some((tab) => tab.size)
      ? undefined
      : JSON.stringify([
          doc.lyrics?.default,
          staves.map(({ track }) => [
            track,
            trackTranspose(doc, track),
            doc.tracks.find((t) => t.id === track)!.instrument.preset,
          ]),
        ])
  const shownBar = (bar: Bar, ticks: number, key: string) => {
    const at = `${ticks}|${key}|${setting}`
    let shown = shownBars.get(bar)
    if (shown?.setting !== at) {
      const events = staves.map(({ track }) => trackBarEvents(doc, bar, track, ticks, key))
      shownBars.set(bar, (shown = { setting: at, events, kept: {} }))
    }
    return { events: shown.events, kept: shown.kept }
  }
  let index = 0
  const flow: FlowBar[] = doc.sections.flatMap((section) => {
    const contexts = sectionNotation(doc, section, tempo)
    return section.bars.map((bar, i) => {
      const at = index++
      const pass = passes[at]!
      // a tie into the next pass is kept only when that is the next written bar
      const tiesOn = passes[at + 1] === pass + 1 && pass >= 0
      const ticks = contexts[i]!.ticks
      return {
        ...contexts[i]!,
        section: section.id,
        sectionName: section.name,
        sectionStart: i === 0,
        bar: i + 1,
        ...(setting !== undefined
          ? shownBar(bar, ticks, contexts[i]!.key)
          : {
              events: staves.map((staff, k) => {
                if (staff.kind === 'notes')
                  return trackBarEvents(doc, bar, staff.track, ticks, contexts[i]!.key, tabs[k])
                if (pass < 0) return restBar(ticks)
                const events = staff.bars[pass]!
                const last = events.at(-1)
                if (tiesOn || !last?.tie) return events
                const { tie: _tie, ...untied } = last
                return [...events.slice(0, -1), untied]
              }),
            }),
        ...(held
          ? {
              clefs: staves.map(({ kind, track, clef }) =>
                kind === 'notes' && clef !== 'percussion'
                  ? (held.get(bar)!.held[track] ?? clef)
                  : clef,
              ),
            }
          : {}),
        chords: bar.chords ?? [],
      }
    })
  })
  const parts = grandStaffParts(staves.map(trackOf))
  const specs: StaffSpec[] = staves.map((s, k) => ({
    track: s.track,
    clef: s.clef,
    ...(s.kind === 'notes' && trackTranspose(doc, s.track)
      ? { transpose: trackTranspose(doc, s.track) }
      : {}),
    ...(tabOf(trackOf(s)) ? { tab: tabOf(trackOf(s))!.strings.length } : {}),
    tieIn: false,
    ...(s.id !== s.track || s.kind === 'drums' ? { staff: s.id } : {}),
    ...(s.label === null ? { label: false } : {}),
    ...(s.id.endsWith(':low') || (k > 0 && parts[k] !== undefined && parts[k] === parts[k - 1])
      ? { grandLower: true }
      : {}),
    ...(s.kind !== 'notes' ? { light: true } : {}),
  }))
  return flowSystems(flow, specs, width, fillLast, parts)
}
