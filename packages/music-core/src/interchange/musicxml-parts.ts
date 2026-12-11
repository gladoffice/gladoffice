// SPDX-License-Identifier: Apache-2.0
/** MusicXML parts: each part's preset, first clefs and unpitched instruments. */
import { PRESETS, type InstrumentPreset, type Track, type TrackClef } from '../model'
import { presetForProgram } from './gm'
import { child, children, descendants, number, value, type Xml } from './musicxml-xml'

/** our presets longest first, so a name finds the most specific one */
const PRESET_NAMES = Object.keys(PRESETS).sort((a, b) => b.length - a.length)

/**
 * A part's preset: our own preset name (as our export writes it), else its General MIDI
 * program (MusicXML counts programs and channels from 1), else a preset its instrument or
 * part name names as a word ("Piano", "Violin I"), else General MIDI's default program,
 * the acoustic piano.
 */
export function presetForPart(definition: Xml | undefined): InstrumentPreset {
  const name = value(child(definition, 'score-instrument'), 'instrument-name')
  if (Object.hasOwn(PRESETS, name)) return name as InstrumentPreset
  // MuseScore 4 writes a sung part's program as an oboe's; its sound id still says voice
  const sound = value(child(definition, 'score-instrument'), 'instrument-sound')
  if (sound.startsWith('voice.')) return 'choir'
  const midi = child(definition, 'midi-instrument')
  const program = number(midi, 'midi-program', 0)
  if (program >= 1 && program <= 128)
    return presetForProgram(program - 1, number(midi, 'midi-channel', 1) - 1)
  const words = `${name} ${value(definition, 'part-name')}`.toLowerCase()
  const named = PRESET_NAMES.find((preset) =>
    new RegExp(`\\b${preset.toLowerCase()}\\b`).test(words),
  )
  return (named as InstrumentPreset | undefined) ?? presetForProgram(0, 0)
}
/** The key an unpitched instrument without a General MIDI key plays (a woodblock). */
export const WOODBLOCK_KEY = 76
/** An unpitched instrument of a part: its name and General MIDI percussion key (0-based). */
export interface Percussion {
  name: string
  key?: number
}
export interface SourcePart {
  id: string
  name: string
  preset: InstrumentPreset
  measures: Xml[]
  staves: string[]
  /**
   * Lanes by staff: the staff itself for pitched notes, `staff|instrument` for each
   * unpitched instrument written on it (docs/spec/music.md, MusicXML › Percussion).
   */
  lanes: Map<string, string[]>
  percussion: Map<string, Percussion>
  tracks: Map<string, Track>
  /** the source voice → our voice of each lane in the measures so far */
  voices: Map<string, Map<string, number>>
  /** the lane each source voice (`staff:voice`) last wrote to */
  lastLane: Map<string, string>
  /** each staff's first clef, when it is one a track can have (Tracks › Clef) */
  clefs: Map<string, TrackClef>
}

/** A MusicXML clef's sign and line as a track's clef: G2, F4, C3, C4; others none. */
const CLEFS: Record<string, TrackClef> = { G2: 'treble', F4: 'bass', C3: 'alto', C4: 'tenor' }

/** Each staff's first clef in the part (later clef changes are not read). */
export function firstClefs(measures: Xml[]): Map<string, TrackClef> {
  const seen = new Set<string>()
  const clefs = new Map<string, TrackClef>()
  for (const m of measures)
    for (const clef of descendants(m, 'clef')) {
      const staff = clef.attrs.number || '1'
      if (seen.has(staff)) continue
      seen.add(staff)
      const read = CLEFS[`${value(clef, 'sign')}${value(clef, 'line')}`]
      if (read && !child(clef, 'clef-octave-change')) clefs.set(staff, read)
    }
  return clefs
}
/** The unpitched instruments of a part definition, by id. */
export function percussionOf(definition: Xml): Map<string, Percussion> {
  const out = new Map<string, Percussion>()
  const names = new Map(
    children(definition, 'score-instrument').map((s) => [
      s.attrs.id ?? '',
      value(s, 'instrument-name').replace(/\s+/g, ' ').trim(),
    ]),
  )
  for (const midi of children(definition, 'midi-instrument')) {
    const id = midi.attrs.id ?? ''
    const unpitched = number(midi, 'midi-unpitched', 0)
    out.set(id, {
      name: names.get(id) || id,
      ...(unpitched >= 1 && unpitched <= 128 ? { key: unpitched - 1 } : {}),
    })
  }
  for (const [id, name] of names) if (!out.has(id)) out.set(id, { name: name || id })
  return out
}
/**
 * A lane's instrument: the one its notes name, else the part's only (or first) unpitched
 * instrument with a General MIDI key.
 */
export function laneInstrument(part: SourcePart, lane: string): Percussion {
  const id = lane.slice(lane.indexOf('|') + 1)
  const named = part.percussion.get(id)
  if (named?.key !== undefined) return named
  const keyed = [...part.percussion.values()].find((p) => p.key !== undefined)
  return keyed ?? named ?? { name: '' }
}
/**
 * Each note's lane, and our voice for each source voice of each lane in this measure (set
 * in `voices`; docs/spec/music.md, MusicXML): a source voice keeps its number from earlier
 * measures when it is free, else takes the lowest free one, so voices are counted per measure.
 */
export function assignVoices(
  part: SourcePart,
  measure: Xml,
  voices: Map<string, Map<string, number>>,
): Map<Xml, string> {
  const laneOfNote = new Map<Xml, string>()
  const voiceLane = new Map<string, string>()
  const order = new Map<string, string[]>()
  for (const node of measure.children) {
    if (node.name !== 'note') continue
    const staff = value(node, 'staff') || '1',
      voice = value(node, 'voice') || '1'
    const key = `${staff}:${voice}`
    const first = part.lanes.get(staff)?.[0] ?? staff
    // a rest belongs to the lane its voice writes to
    let lane =
      child(node, 'pitch') || child(node, 'unpitched')
        ? laneOf(node, staff)
        : (voiceLane.get(key) ?? part.lastLane.get(key) ?? first)
    if (!part.tracks.has(lane) || (!lane.startsWith(`${staff}|`) && lane !== staff)) lane = first
    voiceLane.set(key, lane)
    laneOfNote.set(node, lane)
    const list = order.get(lane) ?? []
    if (!list.includes(voice)) list.push(voice)
    order.set(lane, list)
  }
  for (const [key, lane] of voiceLane) part.lastLane.set(key, lane)
  for (const [lane, sources] of order) {
    const before = part.voices.get(lane) ?? new Map<string, number>()
    const map = new Map<string, number>()
    const taken = new Set<number>()
    // numbers above 4 only when the measure has more than four voices
    const highest = Math.max(4, sources.length)
    for (const v of sources) {
      const n = before.get(v)
      if (n !== undefined && n <= highest && !taken.has(n)) {
        map.set(v, n)
        taken.add(n)
      }
    }
    for (const v of sources)
      if (!map.has(v)) {
        let n = 1
        while (taken.has(n)) n++
        map.set(v, n)
        taken.add(n)
      }
    voices.set(lane, map)
    const next = new Map([...before].filter(([v, n]) => !map.has(v) && !taken.has(n)))
    for (const [v, n] of map) next.set(v, n)
    part.voices.set(lane, next)
  }
  return laneOfNote
}
/** The lane of a note: its staff, or `staff|instrument` for an unpitched note. */
export function laneOf(node: Xml, staff: string): string {
  if (!child(node, 'unpitched')) return staff
  return `${staff}|${child(node, 'instrument')?.attrs.id ?? ''}`
}
