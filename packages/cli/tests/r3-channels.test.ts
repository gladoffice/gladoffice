// SPDX-License-Identifier: Apache-2.0
// join and addTrack resample only the fewer channels (docs/format/gladaudio.md, Media): a file
// of more channels than the document is mixed down first, one of fewer is spread after.
import { describe, expect, it, vi } from 'vitest'
import { AudioDoc, writeWav } from '@gladoffice/audio-core'
import { loadForDoc } from '../src/formats/audio'

// the channel counts each resample was asked for
const resampled = vi.hoisted(() => [] as number[])
vi.mock('@gladoffice/audio-core', async (original) => {
  const real = await original<typeof import('@gladoffice/audio-core')>()
  return {
    ...real,
    resample: (channels: Float32Array[], from: number, to: number) => {
      resampled.push(channels.length)
      return real.resample(channels, from, to)
    },
  }
})

const RATE = 48_000
const wav = (count: number) =>
  writeWav(
    Array.from({ length: count }, () => new Float32Array(800).fill(0.1)),
    8000,
  )
const docOf = (count: number) => new AudioDoc(RATE, count, [AudioDoc.newTrack('A')])

describe('channels of a file join and addTrack take', () => {
  it('an eight-channel file into a mono document is mixed down before it is resampled', async () => {
    resampled.length = 0
    const out = await loadForDoc(docOf(1), wav(8), 'eight.wav')
    expect(out).toHaveLength(1)
    expect(out[0]).toHaveLength(4800)
    expect(resampled).toEqual([1])
  })

  it('a mono file into an eight-channel document is resampled before it is spread', async () => {
    resampled.length = 0
    const out = await loadForDoc(docOf(8), wav(1), 'mono.wav')
    expect(out).toHaveLength(8)
    expect(out[7]).toHaveLength(4800)
    expect(resampled).toEqual([1])
  })
})
