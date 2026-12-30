// SPDX-License-Identifier: Apache-2.0
// The linked media's waveform (docs/spec/subtitles.md, 9, Media).
import { afterEach, expect, it, vi } from 'vitest'
import { writeWav } from '@gladoffice/audio-core'
import { readWave, wavePeaks } from '../src/wave'

afterEach(() => vi.unstubAllGlobals())

const wanted = () => true

it('a sound too long or too large to decode at once is decoded in pieces', async () => {
  const decodeAudioData = vi.fn(async () => ({
    length: 2,
    getChannelData: () => new Float32Array(2),
  }))
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      decodeAudioData = decodeAudioData
    },
  )
  const file = (size: number) => ({ size, arrayBuffer: async () => new ArrayBuffer(0) }) as File
  // a stream without a length
  expect(await readWave(file(1000), Infinity, wanted)).toBeNull()
  expect(await readWave(file(1000), 7 * 3600, wanted)).toBeNull()

  // silence, then a loud half second in the second channel alone
  const quiet = new Float32Array(3 * 8000)
  const loud = quiet.map((_, i) => (i >= 16000 && i < 20000 ? (i % 2 ? 0.5 : -0.25) : 0))
  const sound = new File([writeWav([quiet, loud], 8000) as BlobPart], 'talk.wav')
  const wave = (await readWave(sound, 21 * 60, wanted))!
  const drawn = [...wavePeaks(wave, 1000, 500, 4)].map((v) => Math.round(v * 100) / 100)
  expect(drawn).toEqual([0, 0, 0, 0, -0.25, 0.5, 0, 0])
  expect(await readWave(sound, 21 * 60, () => false)).toBeNull()
  // no sound at all
  expect(await readWave(new File(['text'], 'a.mp3'), 21 * 60, wanted)).toBeNull()
  expect(decodeAudioData).not.toHaveBeenCalled()

  expect((await readWave(file(1000), 60, wanted))?.clip.length).toBe(2)
})
