// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The encoder probe in Linux WebKit browsers (docs/spec/editors.md, Video and animated GIF
// export › Encoding): WebKitGTK and WPE answer no to every codec until their media stack
// has started, which asking a media element what it plays does.
import { afterEach, expect, it, vi } from 'vitest'
import { browserEncoders, chooseAudioCodec, readySoundCodec } from './encoder'

/** whether the bundled AAC encoder loads (it does not offline before it was ever fetched) */
const bundled = vi.hoisted(() => ({ loads: true, asked: 0 }))
vi.mock('@gladoffice/audio-core/encoders/aac-fallback', () => ({
  registerAacFallback: async () => {
    bundled.asked++
    if (!bundled.loads) throw new TypeError('Failed to fetch dynamically imported module')
    return true
  },
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('the encoder probe wakes the media stack first', async () => {
  let awake = false
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation(() => {
    awake = true
    return 'maybe'
  })
  vi.stubGlobal(
    'VideoEncoder',
    class {
      static isConfigSupported = async (config: VideoEncoderConfig) => ({
        supported: awake,
        config,
      })
    },
  )
  const env = await browserEncoders(1280, 720, 30)
  expect(await env.canEncode('avc')).toBe(true)
})

// docs/spec/video.md, 4 › MP4 sound is AAC: the browser's AAC encoder first, else the
// bundled one (registered by webCodecsSink), which needs only WebAssembly
it('MP4 sound is AAC with the bundled encoder where the browser has none', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe')
  const browser = (codecs: string[]) =>
    vi.stubGlobal('AudioEncoder', {
      isConfigSupported: async (config: AudioEncoderConfig) => ({
        supported: codecs.some((c) => config.codec.startsWith(c)),
        config,
      }),
    })
  browser(['opus'])
  let env = await browserEncoders(1280, 720, 30)
  expect(await env.canEncodeAudio?.('aac')).toBe(true)
  expect(await env.canEncodeAudio?.('opus')).toBe(true)
  expect(await chooseAudioCodec('mp4', env)).toBe('aac')
  // offline before the bundled encoder was ever loaded: the browser's Opus
  bundled.loads = false
  expect(await chooseAudioCodec('mp4', env)).toBe('opus')
  bundled.loads = true
  // no AudioEncoder at all: AAC still, and no Opus
  vi.stubGlobal('AudioEncoder', undefined)
  env = await browserEncoders(1280, 720, 30)
  expect(await env.canEncodeAudio?.('aac')).toBe(true)
  expect(await env.canEncodeAudio?.('opus')).toBe(false)
  expect(await chooseAudioCodec('webm', env)).toBeNull()
  // neither AudioEncoder nor WebAssembly: no sound
  vi.stubGlobal('WebAssembly', undefined)
  env = await browserEncoders(1280, 720, 30)
  expect(env.canEncodeAudio).toBeUndefined()
  expect(await chooseAudioCodec('mp4', env)).toBeNull()
})

it('the export loads the bundled AAC encoder only where the browser refuses AAC', async () => {
  const browser = (codecs: string[]) =>
    vi.stubGlobal('AudioEncoder', {
      isConfigSupported: async (config: AudioEncoderConfig) => ({
        supported: codecs.some((c) => config.codec.startsWith(c)),
        config,
      }),
    })
  // the encoding context (webCodecsSink's, often a Worker) with the browser's AAC: not loaded
  browser(['mp4a', 'opus'])
  bundled.asked = 0
  expect(await readySoundCodec('aac')).toBe('aac')
  expect(await readySoundCodec('opus')).toBe('opus')
  expect(bundled.asked).toBe(0)
  // without it: loaded and registered there
  browser(['opus'])
  expect(await readySoundCodec('aac')).toBe('aac')
  expect(bundled.asked).toBe(1)
})

it('an encoding context that cannot load the bundled AAC encoder writes Opus, else no sound', async () => {
  // the page chose AAC, but the export Worker cannot fetch the encoder's code (offline): the
  // MP4 is written with Opus and says so, never failing on its first audio sample
  vi.stubGlobal('AudioEncoder', {
    isConfigSupported: async (config: AudioEncoderConfig) => ({
      supported: config.codec.startsWith('opus'),
      config,
    }),
  })
  bundled.loads = false
  try {
    expect(await readySoundCodec('aac')).toBe('opus')
    vi.stubGlobal('AudioEncoder', undefined)
    expect(await readySoundCodec('aac')).toBeNull()
    // the page chose Opus, but this context encodes no Opus: no sound, never a failed export
    expect(await readySoundCodec('opus')).toBeNull()
  } finally {
    bundled.loads = true
  }
})
