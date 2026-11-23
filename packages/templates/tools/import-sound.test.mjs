// SPDX-License-Identifier: MIT
// The sound import's pure steps (import-sound-core.mjs; template-semantics.md, Sound file).
import { describe, expect, it } from 'vitest'
import {
  ENCODINGS,
  encodingProblems,
  replaceAudio,
  soundClip,
  untouchedProblem,
} from './import-sound-core.mjs'

const TEMPLATE = {
  id: 'video-x',
  pages: [{ id: 'p', elements: [{ id: 't', type: 'text', text: 'Hi' }] }],
  audio: [
    {
      id: 'music',
      track: 'music',
      src: '',
      piece: 'house-15',
      name: 'M',
      start: 0,
      duration: 9000,
    },
    { id: 'pop', track: 'sfx', src: 'pop', name: 'Pop', start: 480, duration: 300 },
  ],
  film: { grain: 0 },
}

describe('sound import', () => {
  it('replaces every old clip with the one sound file, changing nothing else in the file', () => {
    const text = JSON.stringify(TEMPLATE, null, 2) + '\n'
    const clip = soundClip('video-x', {
      id: 'Q',
      track: 'music',
      src: 'data:',
      name: 'Score',
      start: 0,
      duration: 24000,
      volume: 1,
    })
    expect(clip).toEqual({
      id: 'score',
      track: 'music',
      src: 'asset:video-x.mp3',
      name: 'Score',
      start: 0,
      duration: 24000,
    })
    const next = replaceAudio(text, [clip])
    expect(JSON.parse(next)).toEqual({ ...TEMPLATE, audio: [clip] })
    // the lines around the block are the file's own
    expect(next.startsWith(text.slice(0, text.indexOf('  "audio"')))).toBe(true)
    expect(next.endsWith(text.slice(text.indexOf('  "film"')))).toBe(true)
    expect(() => replaceAudio('{\n  "pages": []\n}\n', [clip])).toThrow(/no top-level/)
  })

  it('a film made from the template is untouched whatever its ids; a moved element is not', () => {
    const fresh = {
      width: 1920,
      kind: 'video',
      pages: [{ id: 'a1', elements: [{ id: 'b1', type: 'text', text: 'Hi', x: 10, sync: 'b1' }] }],
      audio: [],
    }
    const film = {
      width: 1920,
      kind: 'video',
      pages: [{ id: 'z9', elements: [{ id: 'y8', type: 'text', text: 'Hi', x: 10, sync: 'y8' }] }],
      audio: [{ id: 'm', src: 'data:' }],
    }
    expect(untouchedProblem(fresh, film)).toBeUndefined()
    film.pages[0].elements[0].x = 11
    expect(untouchedProblem(fresh, film)).toMatch(/elements\.0\.x: 10 -> 11/)
  })

  it('an encoding passes within 0.1 LU, -2 dBTP and the size cap; V2 is tried before V0', () => {
    const limits = { tolerance: 0.1, maxPeak: -2, maxBytes: 1_500_000 }
    const master = { lufs: -16.9, peak: -2.7 }
    expect(ENCODINGS).toEqual(['2', '0'])
    expect(encodingProblems(master, { lufs: -16.9, peak: -2.7, bytes: 585_878 }, limits)).toEqual(
      [],
    )
    // the held Merri Flats mix at V2: too quiet after the encoder trimmed its top
    expect(encodingProblems(master, { lufs: -17.1, peak: -3.5, bytes: 432_585 }, limits)).toEqual([
      '-17.1 LUFS vs master -16.9 (over 0.1 LU)',
    ])
    expect(encodingProblems(master, { lufs: -16.9, peak: -1.9, bytes: 1_500_001 }, limits)).toEqual(
      ['true peak -1.9 dBTP > -2', '1500001 bytes > 1500000'],
    )
  })
})
