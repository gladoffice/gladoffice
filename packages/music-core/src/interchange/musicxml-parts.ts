// SPDX-License-Identifier: Apache-2.0
/** MusicXML parts: each part's preset, first clefs and unpitched instruments. */
import { PRESETS, type InstrumentPreset, type Track, type TrackClef } from '../model'
import type { TrackTab } from '../tab'
import { presetForProgram } from './gm'
import { VOICE, plainName } from './import-mix'
import { child, children, descendants, number, value, type Xml } from './musicxml-xml'

/**
 * our presets longest first, so a name finds the most specific one; a part called "Singer" is
 * a person's, not the robot singer's
 */
const PRESET_NAMES = Object.keys(PRESETS)
  .filter((preset) => preset !== 'singer')
  .sort((a, b) => b.length - a.length)
/**
 * voice names the mix's pattern leaves out: without words they name instruments too (Bass,
 * Bassi), or they are Renaissance part names, plurals and spellings a choir score uses
 */
const SUNG =
  /\b(bass[eio]?|basses|bas|baryton|alt|altus|bassus|cantus|superius|discantus|quintus|sextus|mezzosoprano|sopranos|altos|tenors|countertenor|treble|voices|voce|voz|veu|chant|ch(oe|œ)ur|singstimme|gesang)\b/
/**
 * voice letters in score order with a number ("t1", "ttbb", "sa"), or a number after them
 * ("ii"); out of order ("tba") they are an abbreviation, not voices
 */
const LETTER = /^((?=[satb])s*a*t*b*([0-9]|i{1,3})?|[0-9]|i{1,3})$/
/**
 * a choir score's voice letters as the whole part name: "S", "A.", "SATB", "T1 T2", "B1, B2",
 * "S I/II"
 */
const voiceLetters = (part: string) => {
  const tokens = part.split(/[\s.,/&+]+/).filter(Boolean)
  return /^[satb]/.test(tokens[0] ?? '') && tokens.every((t) => LETTER.test(t))
}
/**
 * instrument names our preset names miss; continuo parts carry text cues, and "Organo,
 * Violoncello e Basso" is not sung
 */
const NOT_SUNG =
  /\b(continuo|organo|cembalo|violoncell[eoi]?|contrabass[oi]?|double ?bass|kontrabass|bass guitar|sax\w*|(e|electric|acoustic|upright|fretless)[ -]bass)\b/

const namedPreset = (words: string, skip: string[] = []) =>
  PRESET_NAMES.find(
    (preset) => !skip.includes(preset) && new RegExp(`\\b${preset.toLowerCase()}\\b`).test(words),
  ) as InstrumentPreset | undefined

export const sungWord = (note: Xml) =>
  // figured bass is often typed as lyrics ("6", "#", "b7"): a word has two letters together
  children(note, 'lyric').some((lyric) => /\p{L}{2}/u.test(value(lyric, 'text')))

/** Words under a voice's name in a part whose name names no instrument are sung. */
function sungPart(
  definition: Xml | undefined,
  instrument: string,
  sound: string,
  words: boolean,
): boolean {
  if (!words) return false
  const part = plainName(value(definition, 'part-name'))
  const named = [part, plainName(instrument)].find(
    (n) => VOICE.test(n) || SUNG.test(n) || (n === part && voiceLetters(n)),
  )
  if (!named) return false
  // the sound repeats the name's voice word (Alto, wind.reed.saxophone.alto): an instrument of
  // that size. Any other sound proves nothing, sung parts are often kept on a stand-in
  const tokens = named.split(/[^a-z]+/)
  if (sound.split('.').some((s) => s && tokens.includes(s))) return false
  // "bass" and "choir" are our presets too, and name voices here
  return !namedPreset(part, ['bass', 'choir']) && !NOT_SUNG.test(`${part} / ${named}`)
}

/**
 * A part's preset (docs/spec/music/interchange.md, MusicXML import): our own preset name
 * (as our export writes it), else the choir for a voice's sound or for words under a voice's
 * name, else its General MIDI program (MusicXML counts programs and channels from 1), else a
 * preset its instrument or part name names as a word ("Piano", "Violin I"), else General
 * MIDI's default program, the acoustic piano.
 */
export function presetForPart(definition: Xml | undefined, words: boolean): InstrumentPreset {
  const name = value(child(definition, 'score-instrument'), 'instrument-name')
  if (Object.hasOwn(PRESETS, name)) return name as InstrumentPreset
  // MuseScore 4 writes a sung part's program as an oboe's; its sound id still says voice
  const sound = value(child(definition, 'score-instrument'), 'instrument-sound')
  if (sound.startsWith('voice.') || sungPart(definition, name, sound, words)) return 'choir'
  const midi = child(definition, 'midi-instrument')
  const program = number(midi, 'midi-program', 0)
  if (program >= 1 && program <= 128)
    return presetForProgram(program - 1, number(midi, 'midi-channel', 1) - 1)
  return (
    namedPreset(`${name} ${value(definition, 'part-name')}`.toLowerCase()) ?? presetForProgram(0, 0)
  )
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
  /** the tablature of each staff that has one (musicxml-tab.ts) */
  tabs: Map<string, TrackTab>
  /** our export wrote it (`OUR_PART`) */
  ours: boolean
}

/**
 * The mark our export starts each part with: its voice numbers are the track's own, and a
 * rit. or accel. written with the tempo playing is only shown (interchange.md, MusicXML).
 */
export const OUR_PART = 'gladoffice:export'
/** Whether a part's first measure carries `OUR_PART`. */
export const isOurPart = (measures: Xml[]) =>
  children(measures[0], 'direction').some((d) =>
    descendants(d, 'other-direction').some((o) => value(o) === OUR_PART),
  )

/** A MusicXML clef's sign and line as a track's clef: G2, F4, C3, C4; others none. */
const CLEFS: Record<string, TrackClef> = { G2: 'treble', F4: 'bass', C3: 'alto', C4: 'tenor' }

/** A `<clef>` as a track's clef, when it is one a track can have. */
export const readClef = (clef: Xml): TrackClef | undefined =>
  child(clef, 'clef-octave-change')
    ? undefined
    : CLEFS[`${value(clef, 'sign')}${value(clef, 'line')}`]

/** Each staff's first clef in the part (later ones: musicxml-keep.ts, `placeClefs`). */
export function firstClefs(measures: Xml[]): Map<string, TrackClef> {
  const seen = new Set<string>()
  const clefs = new Map<string, TrackClef>()
  for (const m of measures)
    for (const clef of descendants(m, 'clef')) {
      const staff = clef.attrs.number || '1'
      if (seen.has(staff)) continue
      seen.add(staff)
      const read = readClef(clef)
      if (read) clefs.set(staff, read)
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
 * in `voices`; docs/spec/music/interchange.md, MusicXML): a source voice keeps its number from
 * earlier measures when it is free, else (in a part our export wrote) its own number, else the
 * lowest free one, so voices are counted per measure.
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
    // our export's numbers are the track's own; another program's are labels
    if (part.ours)
      for (const v of sources) {
        const own = Number(v)
        if (!map.has(v) && Number.isInteger(own) && own >= 1 && own <= 8 && !taken.has(own)) {
          map.set(v, own)
          taken.add(own)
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
/**
 * Each part of a `part-group` with a brace of two or more parts, and the group's first part:
 * one grand staff, as our export writes one (docs/spec/music/interchange.md, MusicXML).
 */
export function bracedParts(partList: Xml | undefined): Map<string, string> {
  const braced = new Map<string, string>()
  const open = new Map<string, string[]>()
  let inner: string[] | undefined
  for (const node of partList?.children ?? []) {
    if (node.name === 'score-part') inner?.push(node.attrs.id ?? '')
    if (node.name !== 'part-group') continue
    const number = node.attrs.number ?? '1'
    if (node.attrs.type === 'start' && value(node, 'group-symbol') === 'brace')
      open.set(number, (inner = []))
    else if (node.attrs.type === 'stop' && open.has(number)) {
      const members = open.get(number)!
      if (members.length > 1) for (const id of members) braced.set(id, members[0]!)
      open.delete(number)
      inner = [...open.values()].at(-1)
    }
  }
  return braced
}
/** The lane of a note: its staff, or `staff|instrument` for an unpitched note. */
export function laneOf(node: Xml, staff: string): string {
  if (!child(node, 'unpitched')) return staff
  return `${staff}|${child(node, 'instrument')?.attrs.id ?? ''}`
}
