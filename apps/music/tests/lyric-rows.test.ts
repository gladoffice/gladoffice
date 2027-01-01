// SPDX-License-Identifier: Apache-2.0
// Two voices of one staff that sing different words (docs/spec/music/score-model.md, Lyrics on
// the score).
import { expect, it, vi } from 'vitest'
import { applyMusicOps, type MusicDoc } from '@gladoffice/music-core'
import { layoutScore } from '../src/full-score'
import { lyricFieldAt } from '../src/lyrics'
import { drawSystem } from '../src/notation'
import { score, setupEditor } from './editor-open'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))
setupEditor()

const sing = (notes: string, ...words: [voice: number, note: number, text: string][]): MusicDoc => {
  const at = { section: 'a', bar: 1 }
  const result = applyMusicOps(score(), [
    { op: 'setBarNotes', ...at, notes },
    ...words.map(([voice, note, text]) => ({
      op: 'setLyric',
      ...at,
      track: 'melody',
      voice,
      note,
      text,
      lang: 'en',
    })),
  ])
  if ('failure' in result) throw new Error(result.failure.error)
  return result.doc
}
const draw = (doc: MusicDoc) => {
  const { spec } = layoutScore(doc, 2000, false)[0]!
  const target = document.body.appendChild(document.createElement('div'))
  const bars = drawSystem(target, spec)
  const y = (text: string) =>
    [...target.querySelectorAll('.vf-music-lyrics text')]
      .filter((e) => e.textContent === text)
      .map((e) => Number(e.getAttribute('y')))
  return { bars, y, next: bars[0]!.staves[1]!.top }
}
const TWO = 'G4/2 A4/2 v2: C4/2 D4/2'

it('music lyrics: two voices with different words on a beat have a line each', () => {
  const one = draw(sing(TWO, [1, 1, 'high'], [1, 2, 'up']))
  const both = draw(sing(TWO, [1, 1, 'high'], [1, 2, 'up'], [2, 1, 'low'], [2, 2, 'down']))
  expect(both.y('up')).toEqual(both.y('high'))
  expect(both.y('low')[0]! - both.y('high')[0]!).toBe(20)
  expect(both.y('down')).toEqual(both.y('low'))
  // the next staff makes room, and the lyrics field writes on each voice's own line
  expect(both.next - one.next).toBe(20)
  const field = (voice: 1 | 2) =>
    lyricFieldAt(both.bars, 'melody', {
      at: { section: 'a', bar: 1, note: 1, voice },
      verse: 1,
    } as Parameters<typeof lyricFieldAt>[2])!.y
  expect([field(1), field(2)]).toEqual([both.y('high')[0], both.y('low')[0]])
})

it('music lyrics: voices that take turns or sing the same word share the line', () => {
  const turns = draw(sing(TWO, [1, 1, 'high'], [2, 2, 'down']))
  expect(turns.y('down')).toEqual(turns.y('high'))
  const same = draw(sing(TWO, [1, 1, 'la'], [2, 1, 'la']))
  expect(new Set(same.y('la')).size).toBe(1)
})
