// SPDX-License-Identifier: Apache-2.0
// The check of kept instrument sounds loads on use (docs/spec/music/format-ops.md, File
// format › Kept instrument sounds): a file without a kept voice, every 2.0 file, never needs
// it. This file must not import synth/voice-check.ts.
import { describe, expect, it } from 'vitest'
import {
  VoiceCheckNotLoaded,
  applyMusicOps,
  newScore,
  openMusicFile,
  readMusicFile,
  serializeText,
} from '../src'

describe('the check of kept voices', () => {
  it('a file without kept sounds never loads the voice check; one with them loads it on open', async () => {
    const plain = serializeText(newScore())
    expect(readMusicFile(plain).doc).toEqual(newScore())
    const kept = applyMusicOps(newScore(), [{ op: 'setMaster', keepSounds: true }])
    if ('failure' in kept) throw new Error(kept.failure.error)
    const text = serializeText(kept.doc)
    expect(() => readMusicFile(text)).toThrow(VoiceCheckNotLoaded)
    expect((await openMusicFile(text)).doc).toEqual(kept.doc)
    // loaded once, the synchronous reader checks kept voices too
    const bad = JSON.parse(text)
    bad.tracks[0].instrument.voice.nodes[0].extra = 1
    expect(() => readMusicFile(JSON.stringify(bad))).toThrow(
      'tracks[0].instrument.voice.nodes[0].extra: unknown field',
    )
  })
})
