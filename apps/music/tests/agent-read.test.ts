// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { applyMusicOps, newScore } from '@gladoffice/music-core'
import { scoreText } from '../src/agent/surface'

describe('music agent read', () => {
  it('music surface reads lyrics and blended chords', () => {
    const result = applyMusicOps(newScore(), [
      { op: 'set_note', section: 'a', bar: 1, note: 1, pitch: 'C4', dur: '2' },
      { op: 'set_note', section: 'a', bar: 1, note: 2, pitch: 'D4', dur: '2' },
      { op: 'set_lyrics', section: 'a', bar: 1, text: 'Hel-lo_' },
      { op: 'set_lyric', section: 'a', bar: 1, note: 1, verse: 2, text: 'Oh' },
      {
        op: 'set_note',
        section: 'a',
        bar: 2,
        note: 1,
        pitch: 'C4',
        chord: ['E4', 'G4'],
        blend: true,
      },
    ])
    if ('failure' in result) throw new Error(JSON.stringify(result.failure))
    const text = scoreText(result.doc)
    expect(text).toContain('C4/2 lyric="Hel"- lyric2="Oh"')
    expect(text).toContain('D4/2 lyric="lo"_')
    expect(text).toContain('C4+E4+G4/1 blend')
  })
})
