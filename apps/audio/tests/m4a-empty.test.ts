// SPDX-License-Identifier: Apache-2.0
// docs/spec/audio.md, Formats: an empty document saves in every format. WebKit's AAC encoder
// gives no packet for no frames at all (Chromium's gives its priming); Windows' fails its flush.
import { afterEach, expect, it, vi } from 'vitest'
import { encodeM4a } from '../src/encode/m4a'

const browser = vi.hoisted(() => ({ fails: false }))

afterEach(() => {
  vi.unstubAllGlobals()
  browser.fails = false
})

vi.mock('../src/encode/webcodecs', () => ({
  // an encoder that, like WebKit's, writes one packet per 1024 frames it is given and none else
  runEncoder: async (
    _config: unknown,
    channels: Float32Array[],
    frame: number,
    _tail: number,
    progress?: (share: number) => void,
  ) => {
    progress?.(0)
    if (browser.fails) throw new DOMException('Flushing error.', 'EncodingError')
    return {
      packets: Array.from({ length: Math.ceil((channels[0]?.length ?? 0) / frame) }, (_, i) => ({
        data: new Uint8Array([0x21, 0x10, 0x04]),
        timestamp: Math.round((i * frame * 1e6) / 48000),
      })),
    }
  },
}))

vi.mock('@gladoffice/audio-core/encoders/m4a', async (original) => {
  const real = await original<typeof import('@gladoffice/audio-core/encoders/m4a')>()
  return {
    ...real,
    encodeM4aPcm: vi.fn(async () => new Uint8Array([0, 0, 0, 8, 0x62, 0x75, 0x6e, 0x64])),
  }
})

/** the browser's AAC encoder (mocked above) takes the settings */
function browserEncoder() {
  vi.stubGlobal('AudioData', class {})
  vi.stubGlobal('AudioEncoder', { isConfigSupported: async () => ({ supported: true }) })
}

it('an empty document saves as an M4A file even when the encoder gives no packet', async () => {
  browserEncoder()
  const bytes = await encodeM4a([new Float32Array(0), new Float32Array(0)], 48000)
  expect(bytes.length).toBeGreaterThan(0)
  expect(new TextDecoder().decode(bytes.subarray(4, 8))).toBe('ftyp')
})

it("the bundled encoder writes the M4A when the browser's encoder fails", async () => {
  browserEncoder()
  browser.fails = true
  const bytes = await encodeM4a([new Float32Array(0), new Float32Array(0)], 48000)
  expect(new TextDecoder().decode(bytes.subarray(4, 8))).toBe('bund')
})

it('a stopped save is not retried with the bundled encoder', async () => {
  browserEncoder()
  browser.fails = true
  const stop = new AbortController()
  stop.abort()
  const progress = () => stop.signal.throwIfAborted()
  await expect(
    encodeM4a([new Float32Array(0), new Float32Array(0)], 48000, progress),
  ).rejects.toMatchObject({ name: 'AbortError' })
})
