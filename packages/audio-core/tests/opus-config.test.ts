// SPDX-License-Identifier: Apache-2.0
// docs/spec/audio.md, Formats: the Opus encoder takes the `ogg` bitstream format where the
// browser has it, the plain `opus` one otherwise (Chromium refuses `ogg`).
import { afterEach, expect, test, vi } from 'vitest'
import { opusEncoderConfig, supportsOpus } from '../src/encoders/opus-config'

afterEach(() => vi.unstubAllGlobals())

function browser(acceptsOgg: boolean) {
  vi.stubGlobal('AudioData', class {})
  vi.stubGlobal('AudioEncoder', {
    isConfigSupported: async (config: AudioEncoderConfig) => {
      if ((config as { opus?: { format?: string } }).opus?.format === 'ogg' && !acceptsOgg)
        throw new DOMException('Opus Ogg format is unsupported', 'NotSupportedError')
      return { supported: true, config }
    },
  })
}

test('a browser without the ogg bitstream format still encodes Opus', async () => {
  browser(false)
  expect(await supportsOpus()).toBe(true)
  expect((await opusEncoderConfig())?.opus).toEqual({ format: 'opus', frameDuration: 20000 })
})

test('a browser with the ogg bitstream format gets it', async () => {
  browser(true)
  expect((await opusEncoderConfig())?.opus).toEqual({ format: 'ogg', frameDuration: 20000 })
})

test('a browser without WebCodecs encodes no Opus', async () => {
  expect(await supportsOpus()).toBe(false)
  expect(await opusEncoderConfig()).toBeUndefined()
})

test('the Opus bitrate is 160 kbit/s unless Save As chose another', async () => {
  browser(true)
  expect((await opusEncoderConfig())?.bitrate).toBe(160000)
  expect((await opusEncoderConfig(96000))?.bitrate).toBe(96000)
})
