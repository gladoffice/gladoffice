// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { parseKey, parsePitchName } from '../src/theory'
import { writtenKey, writtenName } from '../src/written-key'

const key = (name: string) => parseKey(name)!
const written = (name: string, of: string, transpose: number) =>
  writtenName(parsePitchName(name)!, key(of), transpose, [name])

it('a part reads the song’s key moved by its transposition', () => {
  expect(writtenKey(key('C major'), -2).tonic).toBe('D')
  expect(writtenKey(key('Eb major'), -9).tonic).toBe('C')
  expect(writtenKey(key('A minor'), -7)).toMatchObject({ tonic: 'E', mode: 'minor' })
  // whole octaves keep the key and its name
  expect(writtenKey(key('Gb major'), -12).tonic).toBe('Gb')
  expect(writtenKey(key('C major')).tonic).toBe('C')
})

it('a written note keeps the accidental’s side of the sounding one', () => {
  expect(written('C4', 'C major', -2)).toBe('D4')
  expect(written('Bb3', 'C major', -2)).toBe('C4')
  expect(written('B3', 'C major', -2)).toBe('C#4')
  expect(written('F#4', 'C major', -2)).toBe('G#4')
  expect(written('Gb4', 'C major', -2)).toBe('Ab4')
  expect(written('E2', 'C major', -12)).toBe('E3')
  // the octave of B# and Cb
  expect(written('A#3', 'C major', -2)).toBe('B#3')
  expect(written('Bbb3', 'C major', -2)).toBe('Cb4')
})

it('every written name is the pitch its player reads, in every key and transposition', () => {
  for (const tonic of ['C', 'G', 'B', 'F#', 'C#', 'F', 'Ab', 'Gb', 'Cb'])
    for (const mode of ['major', 'minor']) {
      const info = parseKey(`${tonic} ${mode}`)
      if (!info) continue
      for (const transpose of [-21, -14, -12, -9, -7, -3, -2, -1, 2, 3, 5, 6, 12])
        for (let midi = 40; midi < 90; midi++)
          expect(parsePitchName(writtenName(midi, info, transpose))).toBe(midi - transpose)
    }
})
