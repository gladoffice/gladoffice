// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { availableFormats, encode } from '../src/formats'
import { expectEmptyOggOpus, stubOpusEncoder } from '../../../packages/audio-core/tests/opus-fake'

afterEach(() => vi.unstubAllGlobals())

/** a browser whose Opus encoder takes plain settings and, unless `opusMember`, no `opus` member */
function stubEncoder(opusMember: boolean) {
  vi.stubGlobal('AudioData', class {})
  vi.stubGlobal('AudioEncoder', {
    isConfigSupported: async (config: AudioEncoderConfig) => ({
      supported: config.codec === 'opus' && (opusMember || !('opus' in config)),
    }),
  })
}

it('Save As offers Ogg Opus only when the Opus encoder takes its settings', async () => {
  stubEncoder(false)
  expect((await availableFormats(48000, 2)).map((f) => f.id)).not.toContain('ogg')
  stubEncoder(true)
  expect((await availableFormats(48000, 2)).map((f) => f.id)).toContain('ogg')
})

it('Save As offers M4A only where the browser encodes AAC, and Ogg Opus without it', async () => {
  const browser = (codecs: string[]) => {
    vi.stubGlobal('AudioData', class {})
    vi.stubGlobal('AudioEncoder', {
      isConfigSupported: async (config: AudioEncoderConfig) => ({
        supported: codecs.includes(config.codec),
      }),
    })
  }
  browser(['mp4a.40.2', 'opus'])
  expect((await availableFormats(48000, 2)).map((f) => f.id)).toEqual(
    expect.arrayContaining(['m4a', 'ogg']),
  )
  browser(['opus'])
  const ids = (await availableFormats(48000, 2)).map((f) => f.id)
  expect(ids).not.toContain('m4a')
  expect(ids).toContain('ogg')
})

it('an empty recording saves as a valid Ogg Opus of zero length', async () => {
  stubOpusEncoder()
  expectEmptyOggOpus(await encode('ogg', [new Float32Array(0), new Float32Array(0)], 48000))
})
