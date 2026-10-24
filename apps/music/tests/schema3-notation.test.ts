// SPDX-License-Identifier: Apache-2.0
// Schema 3 marks in the editor (docs/spec/music.md, Schema 3 and Editor).
import { describe, expect, it } from 'vitest'
import { newScore, type Bar, type NoteEvent } from '@gladoffice/music-core'
import { scoreText } from '../src/agent/surface'

const n = (
  pitch: number | null,
  base: NoteEvent['dur']['base'] = 4,
  extra: Partial<NoteEvent> = {},
): NoteEvent => ({ pitch, dur: { base }, ...extra })
const bar = (events: NoteEvent[], extra: Partial<Bar> = {}): Bar => ({
  notes: { melody: events },
  ...extra,
})
function score(bars: Bar[]) {
  const doc = newScore()
  doc.global.bpm = 120
  doc.sections = [{ id: 'a', name: 'A', bars }]
  return doc
}

describe('music schema 3 surface', () => {
  it('music surface reads schema 3 marks', () => {
    const doc = score([
      bar(
        [
          n(60, 4, {
            dyn: 'sfp',
            slur: { start: [1] },
            hairpin: 'cresc',
            hairpinText: { text: 'cresc.', dashes: true },
            tech: 'pizz',
            words: ['dolce'],
            rehearsal: 'A',
          }),
          n(62, 4, { trem: { marks: 3 }, ottava: '8va' }),
          n(64, 4, { orn: { type: 'trill', upper: 65, line: true } }),
          n(65, 4, { slur: { end: [1] } }),
        ],
        { tempoAt: [{ at: 96, bpm: 60 }] },
      ),
    ])
    const text = scoreText(doc)
    for (const value of [
      'dyn=sfp',
      'slur=(1',
      'slur=1)',
      'hairpinText="cresc."-',
      'tech=pizz',
      'words="dolce"',
      'rehearsal=A',
      'trem=3',
      'ottava=8va',
      'orn=trill:F4~',
      'tempoAt=[{"at":96,"bpm":60}]',
    ])
      expect(text).toContain(value)
  })
})
