// SPDX-License-Identifier: Apache-2.0
/**
 * Music theory through tonal (docs/spec/music.md): keys, spelling a MIDI pitch in a key,
 * diatonic steps, chord symbols and the diatonic chords a chord editor suggests.
 */
import { get as getChord } from '@tonaljs/chord'
import { majorKey, minorKey } from '@tonaljs/key'
import { get as getNote } from '@tonaljs/note'

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const
const NATURAL = [0, 2, 4, 5, 7, 9, 11]
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']

export interface KeyInfo {
  tonic: string
  mode: 'major' | 'minor'
  /** the seven note names of the scale */
  scale: string[]
  /** sharps (positive) or flats (negative) in the key signature */
  alteration: number
  /** the diatonic triads, degree I to vii */
  triads: string[]
  /** the key as VexFlow writes a key signature: "D", "Bm" */
  signature: string
}

const keys = new Map<string, KeyInfo>()

/**
 * "D major", "B minor", "Eb", "F#m": the key, or undefined when tonal does not know it. Each
 * is made once: the layout of a symphony asks for thousands.
 */
export function parseKey(text: string): KeyInfo | undefined {
  const known = keys.get(text)
  if (known) return known
  const key = makeKey(text)
  if (key) keys.set(text, key)
  return key
}

function makeKey(text: string): KeyInfo | undefined {
  const match = /^\s*([A-Ga-g](?:#{1,2}|b{1,2})?)\s*(major|minor|maj|min|m)?\s*$/i.exec(text)
  if (!match) return undefined
  const tonic = match[1]![0]!.toUpperCase() + match[1]!.slice(1)
  const minor = !!match[2] && /^(minor|min|m)$/i.test(match[2]) && match[2] !== 'M'
  if (minor) {
    const key = minorKey(tonic)
    if (!key.tonic) return undefined
    return {
      tonic,
      mode: 'minor',
      scale: [...key.natural.scale],
      alteration: key.alteration,
      triads: [...key.natural.triads],
      signature: `${tonic}m`,
    }
  }
  const key = majorKey(tonic)
  if (!key.tonic) return undefined
  return {
    tonic,
    mode: 'major',
    scale: [...key.scale],
    alteration: key.alteration,
    triads: [...key.triads],
    signature: tonic,
  }
}

/** The canonical spelling of a key: "D major". */
export function keyName(info: KeyInfo): string {
  return `${info.tonic} ${info.mode}`
}

export interface Spelled {
  /** 0 = C … 6 = B */
  letter: number
  /** -2 … 2 */
  alt: number
  octave: number
}

const altOf = (name: string) => getNote(name).alt
const letterIndex = (name: string) => LETTERS.indexOf(name[0] as (typeof LETTERS)[number])

/** The accidental the key signature gives a letter. */
function keyAlt(key: KeyInfo, letter: number): number {
  const name = key.scale.find((n) => letterIndex(n) === letter)
  return name ? altOf(name) : 0
}

function fromParts(letter: number, alt: number, midi: number): Spelled {
  return { letter, alt, octave: Math.floor((midi - NATURAL[letter]! - alt) / 12) - 1 }
}

/**
 * A MIDI pitch as the key spells it: a scale note by its scale name; in a minor key the
 * raised sixth and seventh as their scale letter raised (D minor's C#, G# minor's F##);
 * others by the key's side (docs/spec/music/format-ops.md, pitch spelling). `written` are the
 * event's own names (`NoteEvent.spelled`), which stand before the key's.
 */
export function spell(midi: number, key: KeyInfo, written: string[] = []): Spelled {
  for (const name of written) if (parsePitchName(name) === midi) return parseSpelled(name)!
  const chroma = ((midi % 12) + 12) % 12
  const inScale = key.scale.find((n) => getNote(n).chroma === chroma)
  if (inScale) return fromParts(letterIndex(inScale), altOf(inScale), midi)
  if (key.mode === 'minor')
    for (const degree of key.scale.slice(5)) {
      if ((getNote(degree).chroma + 1) % 12 === chroma)
        return fromParts(letterIndex(degree), altOf(degree) + 1, midi)
    }
  const name = (key.alteration < 0 ? FLATS : SHARPS)[chroma]!
  return fromParts(letterIndex(name), altOf(name), midi)
}

export function midiOf(s: Spelled): number {
  return (s.octave + 1) * 12 + NATURAL[s.letter]! + s.alt
}

export const accidental = (alt: number) =>
  alt > 0 ? '#'.repeat(alt) : alt < 0 ? 'b'.repeat(-alt) : ''

/** "F#5" */
export function spelledName(s: Spelled): string {
  return `${LETTERS[s.letter]}${accidental(s.alt)}${s.octave}`
}
export const pitchName = (midi: number, key: KeyInfo, written?: string[]) =>
  spelledName(spell(midi, key, written))

/**
 * An ornament's auxiliary (docs/spec/music.md, Schema 3): the letter above (1) or below
 * (-1) the note as `written` or the key spells it, with the key signature's accidental or `alt`.
 */
export function ornamentNeighbor(
  midi: number,
  direction: 1 | -1,
  key: KeyInfo,
  alt?: number,
  written?: string[],
): number {
  const s = spell(midi, key, written)
  const total = s.letter + direction
  const letter = ((total % 7) + 7) % 7
  const octave = s.octave + Math.floor(total / 7)
  return midiOf({ letter, octave, alt: alt ?? keyAlt(key, letter) })
}

/** The note `steps` letters away, keeping its offset from the key signature. */
export function stepSpelled(
  midi: number,
  steps: number,
  key: KeyInfo,
  written?: string[],
): Spelled {
  const s = spell(midi, key, written)
  const deviation = s.alt - keyAlt(key, s.letter)
  const total = s.letter + steps
  const letter = ((total % 7) + 7) % 7
  const octave = s.octave + Math.floor(total / 7)
  return { letter, octave, alt: keyAlt(key, letter) + deviation }
}
export const diatonicStep = (midi: number, steps: number, key: KeyInfo, written?: string[]) =>
  midiOf(stepSpelled(midi, steps, key, written))

/** The letter at a staff position, with the key signature's accidental. */
export function staffPitch(letter: number, octave: number, key: KeyInfo): number {
  return midiOf({ letter, octave, alt: keyAlt(key, letter) })
}

/** "F#5", "c4", "Bb3" → its letter, accidental and octave, or undefined. */
function parseSpelled(text: string): Spelled | undefined {
  const match = /^\s*([A-Ga-g])(#{1,2}|b{1,2})?(-?\d)\s*$/.exec(text)
  if (!match) return undefined
  const letter = letterIndex(match[1]!.toUpperCase())
  const alt = match[2] ? (match[2][0] === '#' ? 1 : -1) * match[2].length : 0
  return { letter, alt, octave: Number(match[3]) }
}

/** "F#5", "c4", "Bb3" → MIDI, or undefined. */
export function parsePitchName(text: string): number | undefined {
  const spelled = parseSpelled(text)
  const midi = spelled ? midiOf(spelled) : -1
  return midi >= 0 && midi <= 127 ? midi : undefined
}

/** Pitch names as a key spells them, one table per key. */
const spellings = new Map<string, string[]>()
export function namesFor(key: string): string[] {
  let names = spellings.get(key)
  if (!names) {
    const info = parseKey(key) ?? parseKey('C major')!
    names = Array.from({ length: 128 }, (_, midi) => pitchName(midi, info))
    spellings.set(key, names)
  }
  return names
}

export interface ChordInfo {
  symbol: string
  /** pitch classes of the chord tones, root first */
  tones: number[]
  /** pitch class of the root */
  root: number
  /** pitch class of the bass: the slash note, else the root */
  bass: number
}

/** "No chord": the accompaniment rests from here, as the MusicXML and ABC imports write it. */
const NO_CHORD = 'N.C.'

/** Whether a score may hold `symbol`: a chord tonal knows, or "no chord". */
export const isChordSymbol = (symbol: string): boolean =>
  symbol === NO_CHORD || parseChord(symbol) !== undefined

/**
 * A chord symbol with its root and slash bass in upper case, trimmed: "am" → "Am",
 * "bbm7/f" → "Bbm7/F", "nc" → "N.C." (docs/spec/music.md, Op catalog).
 */
export function normalizeChordSymbol(symbol: string): string {
  if (/^n\.?c\.?$/i.test(symbol.trim())) return NO_CHORD
  return symbol
    .trim()
    .replace(/^[a-g]/, (root) => root.toUpperCase())
    .replace(
      /\/([a-g])((?:#{1,2}|b{1,2})?)$/,
      (_, bass: string, alt: string) => `/${bass.toUpperCase()}${alt}`,
    )
}

const chordCache = new Map<string, ChordInfo | null>()

/** A chord symbol tonal knows ("Cmaj7/E", "F#m", "G"), or undefined. */
export function parseChord(symbol: string): ChordInfo | undefined {
  const cached = chordCache.get(symbol)
  if (cached !== undefined) return cached ?? undefined
  const chord = getChord(symbol.trim())
  let info: ChordInfo | null = null
  if (!chord.empty && chord.tonic && symbol.trim()) {
    const root = getNote(chord.tonic).chroma
    // tonal lists a slash chord from its bass; the tones go root first
    const tones = [...new Set(chord.notes.map((n) => getNote(n).chroma))]
    const from = tones.indexOf(root)
    const ordered = from > 0 ? [...tones.slice(from), ...tones.slice(0, from)] : tones
    info = {
      symbol: symbol.trim(),
      tones: ordered,
      root,
      bass: chord.bass ? getNote(chord.bass).chroma : root,
    }
  }
  chordCache.set(symbol, info)
  return info ?? undefined
}

/** The names of a chord symbol's tones ("Bb", "D", "F"), none for a symbol tonal does not know. */
export const chordNotes = (symbol: string): string[] => getChord(symbol.trim()).notes

/** The lowest MIDI pitch of a pitch class at or above `low`. */
export function lowestAtOrAbove(pitchClass: number, low: number): number {
  return low + ((((pitchClass - low) % 12) + 12) % 12)
}

/** The chords a chord editor suggests: the key's diatonic triads. */
export function diatonicChords(key: KeyInfo): string[] {
  return key.triads.map((t) => t.replace(/dim$/, 'dim'))
}

/** Tonics with the fewest accidentals, by pitch class (docs/spec/music.md, transposePiece). */
const MAJOR_TONICS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const MINOR_TONICS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B']

/** A key moved by semitones, spelled with the fewest accidentals: "C major" +1 → "Db major". */
export function transposeKey(key: KeyInfo, semitones: number): KeyInfo {
  const chroma = (((getNote(key.tonic).chroma + semitones) % 12) + 12) % 12
  const tonic = (key.mode === 'major' ? MAJOR_TONICS : MINOR_TONICS)[chroma]!
  return parseKey(`${tonic} ${key.mode}`)!
}

/** A chord symbol with its root and slash bass renamed. */
export function renameChord(symbol: string, note: (name: string) => string): string {
  const match = /^([A-G](?:#{1,2}|b{1,2})?)(.*?)(?:\/([A-G](?:#{1,2}|b{1,2})?))?$/.exec(
    symbol.trim(),
  )
  if (!match) return symbol
  return `${note(match[1]!)}${match[2]}${match[3] ? `/${note(match[3])}` : ''}`
}

/** A chord symbol moved by semitones, its root and slash bass spelled in `key`: "D/F#" +3 in F → "F/A". */
export const transposeChord = (symbol: string, semitones: number, key: KeyInfo): string =>
  renameChord(symbol, (name) => {
    const s = spell(getNote(name).chroma + semitones + 60, key)
    return `${LETTERS[s.letter]}${accidental(s.alt)}`
  })
