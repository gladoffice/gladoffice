// SPDX-License-Identifier: Apache-2.0
/**
 * Tracks (docs/spec/music.md, Tracks): a new track's defaults, and freezing an auto track
 * into a notes track that plays exactly what the arranger made of it.
 */
import { arrange, barIndexAt } from './arrange'
import { heldClefs } from './clefs'
import { IMPORT_REVERB_SEND } from './interchange/import-mix'
import {
  DRUM_PRESETS,
  PRESETS,
  TICKS_PER_QUARTER,
  barSteps,
  defaultMix,
  defaultParams,
  defaultTracks,
  durationFor,
  fillTicks,
  presetGroup,
  rests,
  type Bar,
  type InstrumentPreset,
  type MusicDoc,
  type NoteEvent,
  type Track,
  type TrackClef,
  type VoiceNo,
} from './model'

export const TRACK_ROLES = ['melody', 'pad', 'arp', 'bass', 'drums'] as const
export type TrackRoleName = (typeof TRACK_ROLES)[number]
export const DRUM_PARTS = ['kick', 'snare', 'hat'] as const
export type DrumPart = (typeof DRUM_PARTS)[number]

/** Bowed strings take their stage seat as the default import mix seats one (Default import mix). */
const SEATS: Partial<Record<InstrumentPreset, number>> = {
  violin: -0.5,
  fiddle: -0.5,
  stringSection: -0.5,
  viola: 0.55,
  cello: -0.2,
  doubleBass: 0.2,
}

interface NewTrack {
  kind: 'notes' | 'auto'
  role?: TrackRoleName
  drum?: DrumPart
  preset?: InstrumentPreset
  name?: string
  id: string
}

/**
 * A new track with the defaults of a new score's track of its role (docs/spec/music.md,
 * Tracks): its instrument, mix and, for an auto track, pattern; a bowed string notes track
 * takes its seat instead.
 */
export function newTrack(doc: MusicDoc, spec: NewTrack): Track {
  const role = spec.role ?? (spec.kind === 'notes' ? 'melody' : undefined)
  if (!role) throw new Error('an auto track needs a role: pad, arp, bass or drums')
  if (spec.kind === 'auto' && role === 'melody')
    throw new Error('an auto track plays pad, arp, bass or drums, not melody')
  const templateId = role === 'drums' ? (spec.drum ?? 'kick') : role
  const template = defaultTracks().find((t) => t.id === templateId)!
  const preset = spec.preset ?? template.instrument.preset
  const seat = spec.kind === 'notes' ? SEATS[preset] : undefined
  const track: Track = {
    id: spec.id,
    name: spec.name ?? template.name,
    kind: spec.kind,
    instrument: { preset, params: defaultParams(preset) },
    mix:
      seat !== undefined
        ? defaultMix({ pan: seat, reverbSend: IMPORT_REVERB_SEND })
        : { ...template.mix },
  }
  if (spec.kind === 'auto') {
    const pattern = structuredClone(template.pattern!)
    if (pattern.role === 'drums') {
      const length = barSteps(doc.global.timeSig)
      pattern.steps = Array.from({ length }, (_, i) => pattern.steps[i % pattern.steps.length] ?? 0)
    }
    track.role = template.role
    track.pattern = pattern
  }
  return track
}

/** Remove a track's pattern overrides from every section and bar. */
export function dropOverrides(doc: MusicDoc, id: string): void {
  const drop = (owner: { patterns?: Record<string, unknown> }) => {
    if (!owner.patterns || !(id in owner.patterns)) return
    delete owner.patterns[id]
    if (!Object.keys(owner.patterns).length) delete owner.patterns
  }
  for (const section of doc.sections) {
    drop(section)
    section.bars.forEach(drop)
  }
}

export class FreezeError extends Error {}

/** a 64th, in beats: every written onset and length is a multiple of it */
const GRID = 1 / 16
const onGrid = (beats: number) => Math.abs(beats / GRID - Math.round(beats / GRID)) < 1e-6

interface Piece {
  voice: VoiceNo
  at: number
  ticks: number
  pitches: number[]
  vel: number
  /** continues into the next bar */
  tie: boolean
}

/**
 * Turn an auto track into a notes track whose notes are the arranger's events for it
 * (docs/spec/music.md, Tracks › Freeze), so it sounds the same. Mutates `doc`; throws
 * `FreezeError` when the events cannot be written exactly.
 */
export function freezeTrack(doc: MusicDoc, id: string): number {
  const track = doc.tracks.find((t) => t.id === id)
  if (!track || track.kind !== 'auto') throw new FreezeError(`"${id}" is not an auto track`)
  const arrangement = arrange(doc)
  const { bars, totalBeats } = arrangement
  const events = arrangement.tracks.find((t) => t.track.id === id)!.events
  // voices: each event takes the lowest voice that is free at its start
  const ends: number[] = []
  const byBar = new Map<number, Piece[]>()
  for (const event of events) {
    const end = event.start + event.dur
    if (!onGrid(event.start) || !onGrid(event.dur))
      throw new FreezeError(
        `a note at beat ${event.start} lasting ${event.dur} beats is not on the 64th-note grid`,
      )
    if (end > totalBeats + 1e-9)
      throw new FreezeError(`a note at beat ${event.start} plays past the end of the score`)
    if (event.pitches.some((p) => p < 0 || p > 127))
      throw new FreezeError(`a note at beat ${event.start} is outside MIDI 0-127`)
    let v = ends.findIndex((e) => e <= event.start + 1e-9)
    if (v < 0) {
      if (ends.length >= 8)
        throw new FreezeError(`more than 8 notes overlap at beat ${event.start}`)
      v = ends.length
      ends.push(0)
    }
    ends[v] = end
    // cut at bar lines, tied across them
    let at = event.start
    for (let i = barIndexAt(bars, at); at < end - 1e-9; i++) {
      const t = bars[i]!
      const stop = Math.min(end, t.start + t.beats)
      const list = byBar.get(i) ?? []
      list.push({
        voice: (v + 1) as VoiceNo,
        at: Math.round((at - t.start) * TICKS_PER_QUARTER),
        ticks: Math.round((stop - at) * TICKS_PER_QUARTER),
        pitches: event.pitches,
        vel: event.vel,
        tie: stop < end - 1e-9,
      })
      byBar.set(i, list)
      at = stop
    }
  }
  const written = new Map<Bar, string>()
  bars.forEach((t, i) => {
    const length = Math.round(t.beats * TICKS_PER_QUARTER)
    const list = byBar.get(i) ?? []
    const voices = [...new Set([1, ...list.map((p) => p.voice)])].sort((a, b) => a - b) as VoiceNo[]
    const notes = voices.flatMap((voice) => {
      const out: NoteEvent[] = []
      let cursor = 0
      for (const p of list.filter((x) => x.voice === voice)) {
        if (p.at > cursor) out.push(...rests(p.at - cursor))
        const durations = durationFor(p.ticks) ? [durationFor(p.ticks)!] : fillTicks(p.ticks)
        durations.forEach((dur, k) => {
          const [pitch, ...chord] = p.pitches
          out.push({
            pitch: pitch!,
            ...(chord.length ? { chord } : {}),
            dur,
            ...(k < durations.length - 1 || p.tie ? { tie: true as const } : {}),
            ...(p.vel !== 1 ? { vel: p.vel } : {}),
            ...(chord.length ? { blend: true as const } : {}),
          })
        })
        cursor = p.at + p.ticks
      }
      if (cursor < length) out.push(...rests(length - cursor))
      return out.map((e) => (voice === 1 ? e : { ...e, voice: voice as Exclude<VoiceNo, 1> }))
    })
    const bar = t.section.bars[t.bar - 1]!
    const text = JSON.stringify(notes)
    const seen = written.get(bar)
    if (seen !== undefined && seen !== text)
      throw new FreezeError(
        `bar ${t.bar} of section "${t.section.name}" plays differently in different passes; a notes track plays every pass of a bar the same`,
      )
    written.set(bar, text)
    if (list.length) bar.notes[id] = notes
    else delete bar.notes[id]
  })
  track.kind = 'notes'
  delete track.role
  delete track.pattern
  dropOverrides(doc, id)
  return events.length
}

const HANDS = /^(.*?)\s*\b(r|l)(?:ight hand|eft hand|h)$/i
const STAVES = /^(.*) ([12])$/
/** The prefix of a part the file names: read with confidence, unlike one guessed from names. */
export const NAMED_PART = 'part:'

/**
 * Each staff's part for cross-staff slurs and the MusicXML export's grand staves (editor.md,
 * Bar context): a track's own `part` (a MusicXML import's), else a grand staff is two
 * neighbouring tracks of one preset named as one instrument's hands ("Right hand", "Primo
 * left hand", the library's names; "Piano RH") or, for a keyboard, its two staves ("Piano 1",
 * "Piano 2", as a MusicXML import names them). Every other staff is a part of its own.
 */
export function grandStaffParts(
  tracks: ({ name: string; part?: string; instrument: { preset: InstrumentPreset } } | undefined)[],
): (string | undefined)[] {
  const parts: (string | undefined)[] = tracks.map((t, k) =>
    t ? (t.part !== undefined ? NAMED_PART + t.part : String(k)) : undefined,
  )
  tracks.forEach((low, k) => {
    const high = tracks[k - 1]
    if (!high || !low || high.instrument.preset !== low.instrument.preset) return
    if (high.part !== undefined || low.part !== undefined) return
    // [instrument, staff] of each name, lower-cased
    const split = (re: RegExp, name: string) =>
      re
        .exec(name)
        ?.slice(1)
        .map((s) => s.toLowerCase()) ?? ['', '']
    const pair = (re: RegExp, first: string, second: string) => {
      const [a, b] = [split(re, high.name), split(re, low.name)]
      return a[1] === first && b[1] === second && a[0] === b[0]
    }
    const keys = presetGroup(low.instrument.preset) === 'keys'
    if (pair(HANDS, 'r', 'l') || (keys && pair(STAVES, '1', '2'))) parts[k] = parts[k - 1]
  })
  return parts
}

/** How far a track sounds from where its staff writes it; a drum voice's staff has no pitches. */
export function trackTranspose(doc: MusicDoc, trackId: string): number {
  const track = doc.tracks.find((t) => t.id === trackId)
  return track && !DRUM_PRESETS.includes(track.instrument.preset) ? (track.transpose ?? 0) : 0
}

/**
 * The clef a notes track's staff shows (docs/spec/music.md, Tracks › Clef): its own, else
 * bass when most of its notes, as the staff writes them, lie below middle C, else treble; with no note yet, the clef
 * its instrument's range sits in. Notes read in a clef change do not count: they are not on it. A drum voice has the percussion staff.
 */
export function trackClef(
  doc: MusicDoc,
  trackId: string,
  transpose = trackTranspose(doc, trackId),
): TrackClef | 'percussion' {
  const track = doc.tracks.find((t) => t.id === trackId)
  if (!track) return 'treble'
  if (DRUM_PRESETS.includes(track.instrument.preset)) return 'percussion'
  if (track.clef) return track.clef
  const middle = 60 + transpose
  let low = 0
  let all = 0
  for (const [bar, { held }] of heldClefs(doc))
    if (!held[trackId])
      for (const event of bar.notes[trackId] ?? [])
        if (event.pitch !== null) {
          all++
          if (event.pitch < middle) low++
        }
  if (all) return low / all > 0.5 ? 'bass' : 'treble'
  const range = PRESETS[track.instrument.preset]?.range
  return range && (range[0] + range[1]) / 2 < middle ? 'bass' : 'treble'
}
