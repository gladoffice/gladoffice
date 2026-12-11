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
