// SPDX-License-Identifier: MIT
// The sound import's pure steps (import-sound-core.mjs; template-semantics.md, Sound file).
import { describe, expect, it } from 'vitest'
import { replaceAudio, soundClip } from './import-sound-core.mjs'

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
})
