// SPDX-License-Identifier: Apache-2.0
// Whether AAC can be written for one export, and the bundled encoder loaded only where it is
// needed (docs/spec/video.md, 4 › The bundled AAC encoder).
import { Quality, canEncodeAudio } from 'mediabunny'
import { afterEach, expect, it, vi } from 'vitest'
import { AAC_BITRATE, AAC_MAX_CHANNELS, AAC_RATES, aacWritable } from '../src/encoders/aac-choice'

afterEach(() => vi.unstubAllGlobals())

it('the bundled encoder is loaded only where the browser encoder refuses, and a failed load answers no', async () => {
  const load = vi.fn(async () => ({ registerAacFallback: async () => true }))
  // the browser's encoder takes it: nothing is loaded
  expect(await aacWritable(async () => true, load)).toBe(true)
  expect(load).not.toHaveBeenCalled()
  // it refuses: the bundled encoder, probed at the bitrate the export writes
  const register = vi.fn(async (_: { bitrate: number }) => true)
  expect(
    await aacWritable(
      async () => false,
      async () => ({ registerAacFallback: register }),
    ),
  ).toBe(true)
  expect(register).toHaveBeenCalledWith({ bitrate: AAC_BITRATE })
  // offline before the encoder's code was ever fetched: no AAC, and no error
  expect(
    await aacWritable(
      async () => false,
      async () => {
        throw new TypeError('Failed to fetch dynamically imported module')
      },
    ),
  ).toBe(false)
  // a probe that throws counts as a refusal
  expect(
    await aacWritable(
      async () => {
        throw new Error('no')
      },
      async () => ({ registerAacFallback: async () => false }),
    ),
  ).toBe(false)
})

it('a rate or channel count the bundled encoder does not take answers no without loading it', async () => {
  const load = vi.fn(async () => ({ registerAacFallback: async () => true }))
  const refused = async () => false
  expect(await aacWritable(refused, load, { sampleRate: 48000, channels: 6 })).toBe(false)
  expect(await aacWritable(refused, load, { sampleRate: 22050, channels: 2 })).toBe(false)
  expect(load).not.toHaveBeenCalled()
  // the browser's own encoder may take them
  expect(await aacWritable(async () => true, load, { sampleRate: 48000, channels: 6 })).toBe(true)
  for (const sampleRate of AAC_RATES)
    for (let channels = 1; channels <= AAC_MAX_CHANNELS; channels++)
      expect(await aacWritable(refused, load, { sampleRate, channels })).toBe(true)
})

it("every AAC the app writes is 192 kbit/s: Mediabunny's high quality is that bitrate", async () => {
  // the video export and the Video viewer's conversion use Mediabunny's high quality, the M4A
  // export asks 192 kbit/s outright; the fallback is probed at that one bitrate
  const asked: (number | undefined)[] = []
  vi.stubGlobal('AudioEncoder', {
    isConfigSupported: async (config: AudioEncoderConfig) => {
      asked.push(config.bitrate)
      return { supported: false }
    },
  })
  await canEncodeAudio('aac', {
    sampleRate: 48000,
    numberOfChannels: 2,
    quality: new Quality('high'),
  })
  expect(asked).toEqual([AAC_BITRATE])
  expect(AAC_BITRATE).toBe(192000)
})
