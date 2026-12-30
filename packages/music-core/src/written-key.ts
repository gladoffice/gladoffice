// SPDX-License-Identifier: Apache-2.0
// Transposing parts (docs/spec/music/format-ops.md, Tracks › Written key): notes are stored as
// they sound; a part's staff shows them where its player reads them.
import { eventPitches, type NoteEvent } from './model'
import {
  midiOf,
  parsePitchName,
  renameChord,
  spell,
  spelledName,
  transposeChord,
  transposeKey,
  type KeyInfo,
} from './theory'

/** The furthest a part may sound from where it is written, in semitones. */
export const MAX_TRANSPOSE = 36

/** The key a part reads when it sounds `transpose` semitones from where it is written. */
export const writtenKey = (key: KeyInfo, transpose = 0): KeyInfo =>
  transpose % 12 ? transposeKey(key, -transpose) : key

/** Letters by fifths, F first: a sharp is seven fifths up. */
const FIFTHS = 'FCGDAEB'

/** A note's letter and accidental moved by fifths; none past a double accidental. */
function moveLetter(name: string, by: number): string | undefined {
  const alt = name.split('#').length - name.split('b').length
  const fifths = FIFTHS.indexOf(name[0]!) + 7 * alt + by
  const signs = Math.floor(fifths / 7)
  if (Math.abs(signs) > 2) return undefined
  return FIFTHS[fifths - 7 * signs]! + (signs < 0 ? 'b' : '#').repeat(Math.abs(signs))
}

/** "Bb3" moved by fifths to the name of `pitch`; none where that takes more than a double accidental. */
export function moveName(name: string, by: number, pitch: number): string | undefined {
  const moved = moveLetter(name.replace(/-?\d+$/, ''), by)
  // the octave whose name is that pitch: B# and Cb belong to the neighbouring one
  const near = Math.floor(pitch / 12) - 1
  const octave =
    moved && [near, near - 1, near + 1].find((o) => parsePitchName(`${moved}${o}`) === pitch)
  return octave === undefined || !moved ? undefined : `${moved}${octave}`
}

/** A chord symbol moved by fifths, else by `semitones` in `key`. */
export function moveChord(symbol: string, by: number, semitones: number, key: KeyInfo): string {
  let far = false
  const moved = renameChord(symbol, (name) => moveLetter(name, by) ?? ((far = true), name))
  return far ? transposeChord(symbol, semitones, key) : moved
}

/** A chord symbol of the song in `key` as a part that sounds `transpose` semitones away reads it. */
export function writtenChord(symbol: string, key: KeyInfo, transpose: number): string {
  const to = writtenKey(key, transpose)
  return moveChord(symbol, to.alteration - key.alteration, -transpose, to)
}

/**
 * The written name of a sounding pitch: its name in `key` moved by as many fifths as the
 * key is, so every staff agrees on what is a sharp and what is a flat.
 */
export function writtenName(midi: number, key: KeyInfo, transpose = 0, names?: string[]): string {
  const name = spelledName(spell(midi, key, names))
  if (!transpose) return name
  const to = writtenKey(key, transpose)
  const pitch = midi - transpose
  return moveName(name, to.alteration - key.alteration, pitch) ?? spelledName(spell(pitch, to))
}

/** An event as its part's staff writes it. */
export function writtenEvent(event: NoteEvent, key: KeyInfo, transpose = 0): NoteEvent {
  if (!transpose || event.pitch === null) return event
  const move = (pitch: number) => pitch - transpose
  const { orn } = event
  const main = writtenName(event.pitch, key, transpose, event.spelled)
  /** the accidental an auxiliary shows, on the letter beside the written note */
  const sign = (aux: number | undefined, direction: 1 | -1) => {
    const s = spell(move(event.pitch!), key, [main])
    const place = s.octave * 7 + s.letter + direction
    const natural = midiOf({ letter: ((place % 7) + 7) % 7, octave: Math.floor(place / 7), alt: 0 })
    const alt = aux === undefined ? NaN : move(aux) - natural
    return Math.abs(alt) <= 2 ? (alt as NonNullable<typeof orn>['accUpper']) : undefined
  }
  return {
    ...event,
    pitch: move(event.pitch),
    spelled: eventPitches(event).map((p) => writtenName(p, key, transpose, event.spelled)),
    ...(event.chord ? { chord: event.chord.map(move) } : {}),
    ...(Array.isArray(event.tie) ? { tie: event.tie.map(move) } : {}),
    ...(event.extra
      ? {
          extra: event.extra.map((k) =>
            k.pitch === undefined ? k : { ...k, pitch: move(k.pitch) },
          ),
        }
      : {}),
    ...(orn
      ? {
          orn: {
            ...orn,
            ...(orn.upper === undefined ? {} : { upper: move(orn.upper) }),
            ...(orn.lower === undefined ? {} : { lower: move(orn.lower) }),
            ...(orn.accUpper === undefined ? {} : { accUpper: sign(orn.upper, 1) ?? orn.accUpper }),
            ...(orn.accLower === undefined
              ? {}
              : { accLower: sign(orn.lower, -1) ?? orn.accLower }),
          },
        }
      : {}),
  }
}
