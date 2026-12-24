// SPDX-License-Identifier: Apache-2.0
// The linked media's waveform (docs/spec/subtitles.md, 9, Media).
import { afterEach, expect, it, vi } from 'vitest'
import { readWave } from '../src/wave'

afterEach(() => vi.unstubAllGlobals())

it('a sound too long or too large to decode at once is not read', async () => {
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
  expect(await readWave(file(1000), 21 * 60)).toBeNull()
  // a stream without a length
  expect(await readWave(file(1000), Infinity)).toBeNull()
  expect(await readWave(file(201 * 1024 * 1024), 60)).toBeNull()
  expect(decodeAudioData).not.toHaveBeenCalled()
  expect((await readWave(file(1000), 60))?.clip.length).toBe(2)
})
