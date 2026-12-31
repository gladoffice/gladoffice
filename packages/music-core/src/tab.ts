// SPDX-License-Identifier: Apache-2.0
/**
 * Tablature (docs/spec/music/format-ops.md, Tracks › Tablature): the strings under a notes
 * track's staff, and the string and fret each of its notes is played on.
 */
import {
  DRUM_PRESETS,
  eventPitches,
  timeVoice,
  tiedPitches,
  voiceEvents,
  voiceOf,
  VOICE_NUMBERS,
  type Bar,
  type MusicDoc,
  type NoteEvent,
  type Track,
  type VoiceNo,
} from './model'
import { parseKey, pitchName } from './theory'

export interface TrackTab {
  /** the open strings' MIDI pitches, string 1 (the top line) first */
  strings: number[]
  /** the fret the capo is on; the frets written count from it */
  capo?: number
}
export const MIN_STRINGS = 3
export const MAX_STRINGS = 10
export const MAX_CAPO = 12
/** the highest fret the rule plays */
const FRETS = 24
/** the frets a hand reaches without moving */
const REACH = 4

export const TAB_TUNINGS = {
  guitar: [64, 59, 55, 50, 45, 40],
  guitarDropD: [64, 59, 55, 50, 45, 38],
  guitarDadgad: [62, 57, 55, 50, 45, 38],
  bass: [43, 38, 33, 28],
  bass5: [43, 38, 33, 28, 23],
  ukulele: [69, 64, 60, 67],
  mandolin: [76, 69, 62, 55],
} as const
export type TabTuning = keyof typeof TAB_TUNINGS
export const TAB_TUNING_NAMES = Object.keys(TAB_TUNINGS) as TabTuning[]

/** The named tuning of these strings, if any. */
export const tuningOf = (strings: readonly number[]): TabTuning | undefined =>
  TAB_TUNING_NAMES.find((name) => TAB_TUNINGS[name].join() === strings.join())

const C = parseKey('C major')!
/** An open string's name, `F#4` for a sharp whatever the key. */
export const stringName = (pitch: number): string => pitchName(pitch, C)

/** A track's tablature; a track that got a drum voice keeps it unshown. */
export const tabOf = (track: Track | undefined): TrackTab | undefined =>
  track && !DRUM_PRESETS.includes(track.instrument.preset) ? track.tab : undefined

export const hasTabs = (doc: MusicDoc): boolean =>
  doc.tracks.some((t) => t.tab) ||
  doc.sections.some((s) =>
    s.bars.some((b) => Object.values(b.notes).some((es) => es.some((e) => e.strings))),
  )

/** Writes the strings chosen for an event's pitches, in their order; none chosen: no field. */
export function setStrings(event: NoteEvent, strings: (number | undefined)[]): void {
  if (strings.some(Boolean)) event.strings = strings.map((s) => s ?? 0)
  else delete event.strings
}

export interface TabNote {
  pitch: number
  /** 1 is the top line; 0: no string can play it */
  string: number
  fret: number
  /** held over from the note before: not struck, not written */
  tied?: true
}

/** The fret of a pitch on each string (1-based), undefined where it has none. */
export const fretOn = (tab: TrackTab, string: number, pitch: number): number | undefined => {
  const fret = pitch - tab.strings[string - 1]! - (tab.capo ?? 0)
  return fret >= 0 && fret <= FRETS ? fret : undefined
}

/** The strings that can play a pitch. */
export const stringsFor = (tab: TrackTab, pitch: number): number[] =>
  tab.strings.flatMap((_, i) => (fretOn(tab, i + 1, pitch) === undefined ? [] : [i + 1]))

/**
 * The string of each pitch struck together. `fixed` pitches have theirs; the others take the
 * free strings in the order of their pitches, at the least cost: a pitch left out, then a string
 * still sounding (`ringing`), then a stretch past the hand's reach, then high frets.
 */
function place(
  tab: TrackTab,
  pitches: number[],
  fixed: Map<number, number>,
  ringing: Set<number>,
): Map<number, number> {
  const used = new Set(fixed.values())
  const free = tab.strings
    .map((open, i) => ({ open, string: i + 1 }))
    .filter((s) => !used.has(s.string))
    .sort((a, b) => b.open - a.open)
  let rest = pitches.filter((p) => !fixed.has(p)).sort((a, b) => b - a)
  // more notes than strings: the lowest one and the highest ones
  if (rest.length > free.length)
    rest = free.length ? [...rest.slice(0, free.length - 1), rest.at(-1)!] : []
  let best = Infinity
  let chosen: [number, number][] = []
  const reach = [...fixed].flatMap(([p, s]) => fretOn(tab, s, p) || [])
  const search = (p: number, from: number, frets: number[], cost: number, on: typeof chosen) => {
    if (cost >= best) return
    if (p === rest.length) {
      const stretch = Math.max(0, Math.max(...frets) - Math.min(...frets) - REACH)
      const total = cost + (frets.length ? stretch * 50 : 0)
      if (total < best) [best, chosen] = [total, on]
      return
    }
    for (let i = from; i < free.length; i++) {
      const { string } = free[i]!
      const fret = fretOn(tab, string, rest[p]!)
      if (fret === undefined) continue
      const next = fret ? [...frets, fret] : frets
      search(p + 1, i + 1, next, cost + fret + (ringing.has(string) ? 1000 : 0), [
        ...on,
        [rest[p]!, string],
      ])
    }
    search(p + 1, from, frets, cost + 10000, on)
  }
  search(0, 0, reach, 0, [])
  return new Map([...fixed, ...chosen])
}

/** Every note of a track with tablature, on its strings; empty for a track without. */
export function trackTab(doc: MusicDoc, track: Track | undefined): Map<NoteEvent, TabNote[]> {
  const tab = tabOf(track)
  if (!track || !tab) return new Map()
  return tabNotes(
    doc.sections.flatMap((s) => s.bars),
    track.id,
    tab,
  )
}

/** The notes of a track in these bars, one after the other, on the strings of `tab`. */
export function tabNotes(bars: Bar[], track: string, tab: TrackTab): Map<NoteEvent, TabNote[]> {
  const out = new Map<NoteEvent, TabNote[]>()
  /** by voice, the strings of the pitches its last note ties on */
  const ties = new Map<VoiceNo, Map<number, number>>()
  for (const bar of bars) {
    const events = bar.notes[track] ?? []
    const timed = VOICE_NUMBERS.flatMap((voice) => {
      const own = timeVoice(voiceEvents(events, voice))
      if (!own.length) ties.delete(voice)
      // a tuplet's starts are fractions: one beat of two voices may differ in the last bits
      return own.map((t) => ({ ...t, start: Math.round(t.start * 1000) }))
    }).sort((a, b) => a.start - b.start || +!!b.event.grace - +!!a.event.grace)
    /** when each string's note ends */
    const ends = new Map<number, number>()
    for (let i = 0; i < timed.length;) {
      const { start, event } = timed[i]!
      // grace notes come one by one, the notes of a beat together
      const count = event.grace
        ? 1
        : timed.slice(i).findIndex((t) => t.start !== start || t.event.grace)
      const together = timed.slice(i, count < 0 ? undefined : i + count)
      i += together.length
      const held = new Map<number, number>()
      const fixed = new Map<number, number>()
      for (const { event: e } of together)
        for (const [pitch, string] of (!e.grace && ties.get(voiceOf(e))) || [])
          if (eventPitches(e).includes(pitch)) {
            held.set(pitch, string)
            if (string) fixed.set(pitch, string)
          }
      for (const { event: e } of together)
        eventPitches(e).forEach((pitch, k) => {
          const string = e.strings?.[k]
          if (!string || string > tab.strings.length || held.has(pitch) || fixed.has(pitch)) return
          if (fretOn(tab, string, pitch) !== undefined && ![...fixed.values()].includes(string))
            fixed.set(pitch, string)
        })
      const ringing = new Set([...ends].flatMap(([string, end]) => (end > start ? [string] : [])))
      const pitches = [...new Set(together.flatMap((t) => eventPitches(t.event)))]
      const placed = place(
        tab,
        pitches.filter((p) => held.get(p) !== 0),
        fixed,
        ringing,
      )
      for (const { event: e, ticks } of together) {
        const notes = eventPitches(e).map((pitch): TabNote => {
          const string = placed.get(pitch) ?? 0
          if (string) ends.set(string, start + Math.round(ticks * 1000))
          const tied = !e.grace && ties.get(voiceOf(e))?.has(pitch)
          return {
            pitch,
            string,
            fret: string ? fretOn(tab, string, pitch)! : 0,
            ...(tied ? { tied: true as const } : {}),
          }
        })
        if (notes.length) out.set(e, notes)
        if (e.grace) continue
        const on = tiedPitches(e)
        ties.set(
          voiceOf(e),
          new Map(notes.filter((n) => on.includes(n.pitch)).map((n) => [n.pitch, n.string])),
        )
      }
    }
  }
  return out
}

/**
 * Leaves of the strings an import read only those the rule would not choose itself, so a note
 * that is changed later is fingered anew and the file stays small. A note struck with one of
 * those may keep its string too.
 */
export function keepChosenStrings(doc: MusicDoc, track: Track): void {
  const wanted = trackTab(doc, track)
  const chosen = new Map([...wanted].map(([e]) => [e, e.strings]))
  for (const event of chosen.keys()) delete event.strings
  // one more kept string can move its neighbours: the kept ones only grow, so this ends
  for (let changed = true; changed;) {
    changed = false
    const got = trackTab(doc, track)
    for (const [event, notes] of wanted) {
      if (event.strings || !chosen.get(event)) continue
      if (notes.every((n, i) => n.tied || n.string === got.get(event)![i]!.string)) continue
      event.strings = chosen.get(event)!
      changed = true
    }
  }
}
