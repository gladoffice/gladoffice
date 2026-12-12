// SPDX-License-Identifier: Apache-2.0
// M4A export (docs/spec/music.md, M4A): AAC from the browser's encoder, written by Mediabunny.
import { CustomAudioEncoder, EncodedPacket, registerEncoder, type AudioSample } from 'mediabunny'
import { afterEach, expect, it, vi } from 'vitest'
import { audioExportFormats } from '../src/audio-formats'
import { encodeM4a, supportsAac } from '../src/aac-encode'

afterEach(() => vi.unstubAllGlobals())

const stubEncoder = (codecs: string[]) =>
  vi.stubGlobal('AudioEncoder', {
    isConfigSupported: async (config: { codec: string }) => ({
      supported: codecs.includes(config.codec),
    }),
  })

it('music m4a is offered where the browser or the bundled encoder writes AAC', async () => {
  vi.stubGlobal('Worker', class {})
  vi.stubGlobal('AudioData', class {})
  stubEncoder(['opus'])
  // Firefox: Opus but no AAC; the bundled encoder writes M4A
  expect(await audioExportFormats()).toEqual(['mp3', 'ogg', 'm4a', 'flac'])
  // without WebAssembly neither MP3 nor the bundled AAC encoder runs
  vi.stubGlobal('WebAssembly', undefined)
  expect(await audioExportFormats()).toEqual(['ogg', 'flac'])
  vi.unstubAllGlobals()
  vi.stubGlobal('Worker', class {})
  vi.stubGlobal('AudioData', class {})
  stubEncoder(['opus', 'mp4a.40.2'])
  expect(await audioExportFormats()).toEqual(['mp3', 'ogg', 'm4a', 'flac'])
  stubEncoder(['mp4a.40.2'])
  expect(await audioExportFormats()).toEqual(['mp3', 'm4a', 'flac'])
  vi.stubGlobal('AudioEncoder', {
    isConfigSupported: async () => {
      throw new Error('unsupported')
    },
  })
  expect(await supportsAac()).toBe(false)
  vi.stubGlobal('AudioEncoder', undefined)
  expect(await supportsAac()).toBe(false)
})

/** stands in for the browser's AAC encoder: one fake packet per 1,024 frames */
const configs: AudioEncoderConfig[] = []
let frames = 0
class FakeAac extends CustomAudioEncoder {
  static override supports(codec: string) {
    return codec === 'aac'
  }
  init() {
    configs.push(this.config)
  }
  encode(sample: AudioSample) {
    frames += sample.numberOfFrames
    const packet = new EncodedPacket(
      new Uint8Array([0x21, 0x10, 0x04]),
      'key',
      sample.timestamp,
      sample.duration,
    )
    // AudioSpecificConfig: AAC-LC, 48 kHz, stereo
    const description = new Uint8Array([0x11, 0x90])
    this.onPacket(packet, {
      decoderConfig: { codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, description },
    })
  }
  flush() {}
  close() {}
}
registerEncoder(FakeAac)

it('music m4a writes AAC in an MP4 container through Mediabunny', async () => {
  stubEncoder(['mp4a.40.2'])
  // 0.1 s at 48 kHz: the rate AAC takes as it is
  const n = 4800
  const left = new Float32Array(n).map((_, i) => Math.sin(i / 10) * 0.5)
  const bytes = await encodeM4a({ left, right: left.slice(), sampleRate: 48000 })
  const text = new TextDecoder('latin1').decode(bytes)
  expect(text.slice(4, 8)).toBe('ftyp')
  for (const box of ['moov', 'mdat', 'mp4a', 'esds']) expect(text).toContain(box)
  // the movie box comes first, so players start without reading the whole file
  expect(text.indexOf('moov')).toBeLessThan(text.indexOf('mdat'))
  // no export time (video.md, 4, No export time in the MP4): version 0 times after version and flags
  for (const box of ['mvhd', 'tkhd', 'mdhd'])
    expect(Buffer.from(bytes).readBigUInt64BE(text.indexOf(box) + 8), box).toBe(0n)
  expect(frames).toBe(n)
  expect(configs.at(-1)).toMatchObject({ sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 })
  await expect(
    encodeM4a({ left: new Float32Array(0), right: new Float32Array(0), sampleRate: 48000 }),
  ).rejects.toThrow('no audio')
  // no AAC encoder of the browser's and no WebAssembly for the bundled one
  stubEncoder([])
  vi.stubGlobal('WebAssembly', undefined)
  await expect(encodeM4a({ left, right: left, sampleRate: 48000 })).rejects.toThrow('M4A')
})
