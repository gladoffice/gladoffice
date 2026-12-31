// SPDX-License-Identifier: Apache-2.0
// A transposing part on its staff (docs/spec/music/format-ops.md, Tracks › Written key).
import { beforeAll, expect, it } from 'vitest'
import { newScore, parseKey, type NoteEvent } from '@gladoffice/music-core'
import { letterPitch } from '../src/entry'
import { layoutScore } from '../src/full-score'
import { drawSystem } from '../src/notation'
import { writtenSystems } from '../src/score-export'

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => ({
    font: '',
    measureText: (text: string) => ({
      width: 8 * text.length,
      actualBoundingBoxAscent: 8,
      actualBoundingBoxDescent: 2,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: 8 * text.length,
      fontBoundingBoxAscent: 10,
      fontBoundingBoxDescent: 3,
    }),
  })) as unknown as HTMLCanvasElement['getContext']
})

const q = (pitch: number, extra: Partial<NoteEvent> = {}): NoteEvent => ({
  pitch,
  dur: { base: 4 },
  ...extra,
})
function song(transpose?: number) {
  const doc = newScore()
  const [melody] = doc.tracks
  doc.tracks = [
    { ...melody!, ...(transpose ? { transpose } : {}) },
    { ...melody!, id: 'piano', name: 'Piano' },
  ]
  const notes = [
    q(60),
    q(64),
    q(67, { orn: { type: 'trill', upper: 68, accUpper: -1 } }),
    q(60, { chord: [66] }),
  ]
  doc.sections = [{ id: 'a', name: 'A', bars: [{ notes: { melody: notes, piano: notes } }] }]
  doc.form = ['a']
  return doc
}
const draw = (doc: ReturnType<typeof song>) => {
  const { spec } = layoutScore(doc, 2000, false)[0]!
  const target = document.createElement('div')
  document.body.append(target)
  return { spec, target, bars: drawSystem(target, spec) }
}

it('a transposing part has its own key signature, notes and accidentals beside a concert staff', () => {
  const { spec, target, bars } = draw(song(-2))
  const [clarinet, piano] = spec.bars[0]!.events
  expect(clarinet!.map((e) => e.spelled)).toEqual([['D4'], ['F#4'], ['A4'], ['D4', 'G#4']])
  // the trill's flat is on the letter above the written A
  expect(clarinet![2]!.orn).toMatchObject({ upper: 70, accUpper: -1 })
  expect(piano!.map((e) => e.pitches)).toEqual([[60], [64], [67], [60, 66]])
  // D major's two sharps on the clarinet's staff, none on the piano's
  expect(target.querySelectorAll('.vf-keysignature text')).toHaveLength(2)
  // its F# is in the key; the raised fourth is the only sign beside a note, as on the piano
  const [a, b] = bars[0]!.staves
  expect(a!.transpose).toBe(-2)
  // a whole tone up is one line or space
  const half = (a!.bottom - a!.top) / 8
  a!.events.forEach((e, i) =>
    expect(e.heads[0]! - a!.top - (b!.events[i]!.heads[0]! - b!.top)).toBeCloseTo(-half, 0),
  )
})

it('a part without a written key is drawn as before', () => {
  const { spec } = draw(song())
  expect(spec.staves[0]).not.toHaveProperty('transpose')
  expect(spec.bars[0]!.events[0]).toEqual(spec.bars[0]!.events[1])
})

it('a letter typed on a transposing part writes the note its player reads', () => {
  const C = parseKey('C major')!
  // written C sounds B flat; written F is D major's F sharp and sounds E
  expect(letterPitch(0, 60, C, -2)).toBe(59)
  expect(letterPitch(3, 60, C, -2)).toBe(64)
})

it('a printed part has its chord symbols in the key its player reads', () => {
  const doc = song(-2)
  doc.sections[0]!.bars[0]!.chords = [{ beat: 1, symbol: 'C/E' }]
  const symbols = () =>
    writtenSystems(doc, false).flatMap((s) => s.bars.flatMap((b) => b.chords.map((c) => c.symbol)))
  // beside a staff written as it sounds the symbols stay the song's
  expect(symbols()).toEqual(['C/E'])
  doc.tracks.pop()
  expect(symbols()).toEqual(['D/F#'])
  // a bass clarinet reads the clarinet's key, an octave further
  doc.tracks.push({ ...doc.tracks[0]!, id: 'piano', name: 'Bass clarinet', transpose: -14 })
  expect(symbols()).toEqual(['D/F#'])
  doc.tracks[1]!.transpose = -9
  expect(symbols()).toEqual(['C/E'])
})
