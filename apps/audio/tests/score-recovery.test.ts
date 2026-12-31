// SPDX-License-Identifier: Apache-2.0
// A project whose one track is a song (docs/spec/audio.md, Score tracks): what recovers it keeps
// the score, not only its samples.
import { strFromU8, unzipSync } from 'fflate'
import { expect, it, vi } from 'vitest'
import { newScore } from '@gladoffice/music-core'
import { serialize } from '@gladoffice/music-core/file'
import { RATE, click, controls, open, pickNext, ramp, setup, soundFile, ui } from './harness'

vi.mock('../src/score', async (original) => ({
  ...(await original<typeof import('../src/score')>()),
  renderScoreSound: async () => ({ channels: [ramp(1), ramp(1)], sampleRate: RATE }),
}))
setup()

it('the recovery copy of one track that is a song is a project with the score', async () => {
  await open(soundFile([ramp(1), ramp(1)]))
  const song = serialize(newScore('Cue'))
  pickNext(new File([song as Uint8Array<ArrayBuffer>], 'cue.gladmusic'))
  click('toolbar.importAudio')
  await vi.waitFor(() => expect(controls('track.remove')).toHaveLength(2))
  controls('track.remove')[0]!.click()
  await vi.waitFor(() => expect(controls('track.remove')).toHaveLength(1))
  const copy = await ui.handle!.save({ background: true })
  expect(copy.name).toBe('voice.gladaudio')
  const entries = unzipSync(copy.bytes)
  const [score] = Object.keys(entries).filter((name) => name.endsWith('.gladmusic'))
  expect(strFromU8(entries[score!]!)).toBe(strFromU8(song))
})
