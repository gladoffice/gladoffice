// SPDX-License-Identifier: Apache-2.0
// docs/spec/audio.md, Formats: an empty document saves in every format. WebKit's AAC encoder
// gives no packet for no frames at all (Chromium's gives its priming).
import { expect, it, vi } from 'vitest'
import { encodeM4a } from '../src/encode/m4a'

vi.mock('../src/encode/webcodecs', () => ({
  // an encoder that, like WebKit's, writes one packet per 1024 frames it is given and none else
  runEncoder: async (_config: unknown, channels: Float32Array[], frame: number) => ({
    packets: Array.from({ length: Math.ceil((channels[0]?.length ?? 0) / frame) }, (_, i) => ({
      data: new Uint8Array([0x21, 0x10, 0x04]),
      timestamp: Math.round((i * frame * 1e6) / 48000),
    })),
  }),
}))

it('an empty document saves as an M4A file even when the encoder gives no packet', async () => {
  const bytes = await encodeM4a([new Float32Array(0), new Float32Array(0)], 48000)
  expect(bytes.length).toBeGreaterThan(0)
  expect(new TextDecoder().decode(bytes.subarray(4, 8))).toBe('ftyp')
})
