// SPDX-License-Identifier: Apache-2.0
// A fresh session that turns on kept sounds never opened a file with them, so the check of
// kept voices is not loaded yet (format-ops.md, File format › Kept instrument sounds; Song
// ops › stretchRhythm). This file must not import synth/voice-check.ts.
import { describe, expect, it } from 'vitest'
import { applyMusicOps, loadStretchRhythm, newScore } from '../src'

describe('stretchRhythm on a song that keeps its sounds', () => {
  it('music ops stretchRhythm doubles a song that keeps its sounds in a fresh session', async () => {
    await loadStretchRhythm()
    const kept = applyMusicOps(newScore(), [{ op: 'setMaster', keepSounds: true }])
    if ('failure' in kept) throw new Error(kept.failure.error)
    const stretched = applyMusicOps(kept.doc, [{ op: 'stretchRhythm', factor: 2 }])
    expect('failure' in stretched ? stretched.failure.error : '').toBe('')
  })
})
