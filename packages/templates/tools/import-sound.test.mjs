// SPDX-License-Identifier: MIT
// The sound import's pure steps (import-sound-core.mjs; template-semantics.md, Sound file).
import { describe, expect, it } from 'vitest'
import { replaceAudio, soundClip, untouchedProblem } from './import-sound-core.mjs'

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
})
