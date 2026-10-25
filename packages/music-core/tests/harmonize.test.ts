// SPDX-License-Identifier: Apache-2.0
/**
 * The harmonizer on public-domain tunes, written here by hand as test fixtures:
 * "Twinkle, Twinkle, Little Star" (French, 18th century), the "Ode to Joy" theme
 * (Beethoven, 1824) and a short tune in A minor written for this test.
 */
import { describe, expect, it } from 'vitest'
import { newScore, suggestChords, type MusicDoc } from '../src'
import { undoable } from './helpers'

/** A one-section score in `key` and 4/4 from bars of "pitch/duration" tokens. */
function melody(key: string, bars: string[]): MusicDoc {
  const ops: unknown[] = [
    { op: 'set_global', key },
    ...Array.from({ length: Math.max(0, bars.length - 4) }, () => ({
      op: 'add_bar',
      section: 'a',
    })),
  ]
  bars.forEach((text, b) =>
    text.split(' ').forEach((token, n) => {
      const [pitch, dur] = token.split('/')
      ops.push({ op: 'set_note', section: 'a', bar: b + 1, note: n + 1, pitch, dur })
    }),
  )
  // the new score's chords are cleared first, so nothing but the melody counts
  for (let b = 1; b <= 4; b++) ops.unshift({ op: 'set_chord', section: 'a', bar: b, symbol: null })
  return undoable(newScore(), ops)
}
const chords = (doc: MusicDoc, from?: number, to?: number) =>
  suggestChords(doc, { section: 'a', bar: from, toBar: to }).map(
    (c) => `${c.bar}:${c.beat} ${c.symbol}`,
  )

const TWINKLE = ['C4/4 C4/4 G4/4 G4/4', 'A4/4 A4/4 G4/2', 'F4/4 F4/4 E4/4 E4/4', 'D4/4 D4/4 C4/2']
const ODE = [
  'E4/4 E4/4 F4/4 G4/4',
  'G4/4 F4/4 E4/4 D4/4',
  'C4/4 C4/4 D4/4 E4/4',
  'E4/4. D4/8 D4/2',
  'E4/4 E4/4 F4/4 G4/4',
  'G4/4 F4/4 E4/4 D4/4',
  'C4/4 C4/4 D4/4 E4/4',
  'D4/4. C4/8 C4/2',
]

describe('music harmonizer', () => {
  it('music harmonizer gives Twinkle Twinkle I, IV-I, IV-I, V-I', () => {
    expect(chords(melody('C major', TWINKLE))).toEqual([
      '1:1 C',
      '2:1 F',
      '2:3 C',
      '3:1 F',
      '3:3 C',
      '4:1 G',
      '4:3 C',
    ])
    // the same tune in D major gets the same functions
    const d = melody('D major', [
      'D4/4 D4/4 A4/4 A4/4',
      'B4/4 B4/4 A4/2',
      'G4/4 G4/4 F#4/4 F#4/4',
      'E4/4 E4/4 D4/2',
    ])
    expect(suggestChords(d, { section: 'a' }).map((c) => c.degree)).toEqual([
      'I',
      'IV',
      'I',
      'IV',
      'I',
      'V',
      'I',
    ])
  })

  it('music harmonizer ends Ode to Joy with a half cadence and an authentic cadence', () => {
    const result = suggestChords(melody('C major', ODE), { section: 'a' })
    expect(result[0]).toMatchObject({ bar: 1, beat: 1, symbol: 'C' })
    const last = result.filter((c) => c.bar === 8)
    expect(last.map((c) => c.degree)).toEqual(['V', 'I'])
    // the first phrase ends on the dominant
    expect(result.filter((c) => c.bar === 4).at(-1)!.degree).toMatch(/^V/)
    for (const c of result)
      expect(['C', 'Dm', 'Em', 'F', 'G', 'Am', 'G7', 'D', 'E', 'A']).toContain(c.symbol)
  })

  it('music harmonizer harmonizes a minor tune with i, iv, V and i', () => {
    const doc = melody('A minor', [
      'A4/4 C5/4 E5/4 C5/4',
      'D5/4 F5/4 A5/4 F5/4',
      'E5/4 G#5/4 B5/4 G#5/4',
      'A4/1',
    ])
    expect(chords(doc)).toEqual(['1:1 Am', '2:1 Dm', '3:1 E', '4:1 Am'])
  })

  it('music harmonizer is deterministic and scores its alternatives', () => {
    const doc = melody('C major', ODE)
    const a = suggestChords(doc, { section: 'a' })
    expect(suggestChords(doc, { section: 'a' })).toEqual(a)
    for (const c of a) {
      expect(c.score).toBeGreaterThanOrEqual(0)
      expect(c.score).toBeLessThanOrEqual(1)
      expect(c.alternatives).toHaveLength(3)
      expect(c.alternatives.map((x) => x.symbol)).not.toContain(c.symbol)
      const scores = c.alternatives.map((x) => x.score)
      expect([...scores].sort((x, y) => y - x)).toEqual(scores)
    }
    // a range: its end is a cadence of its own, here a half cadence on the dominant
    expect(chords(doc, 1, 4).slice(-2)).toEqual(['4:1 C', '4:3 G'])
  })

  it('music ops harmonize replaces the chords of the range in one step', () => {
    const doc = melody('C major', TWINKLE)
    const done = undoable(doc, [
      { op: 'set_chord', section: 'a', bar: 2, beat: 2, symbol: 'Bdim' },
      { op: 'harmonize', section: 'a', bar: 2, toBar: 4 },
    ])
    expect(done.sections[0]!.bars.map((b) => b.chords ?? [])).toEqual([
      [],
      [
        { beat: 1, symbol: 'F' },
        { beat: 3, symbol: 'C' },
      ],
      [
        { beat: 1, symbol: 'F' },
        { beat: 3, symbol: 'C' },
      ],
      [
        { beat: 1, symbol: 'G' },
        { beat: 3, symbol: 'C' },
      ],
    ])
  })
})
