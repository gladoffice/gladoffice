// SPDX-License-Identifier: Apache-2.0
// No export time in the MP4 (docs/spec/video.md, 4, No export time in the MP4): the 3D
// editor's video. jsdom has no WebCodecs: the frames and the encoder are stand-ins, and the
// MP4 takes VP9, whose stand-in packets Mediabunny muxes without a parameter set.
import { CustomVideoEncoder, EncodedPacket, registerEncoder } from 'mediabunny'
import { afterEach, expect, it, vi } from 'vitest'
import { exportVideo } from '../src/video/encode'
import { exportFormats } from '../src/video/plan'

vi.mock('@gladoffice/viewer-video/formats', async (original) => {
  const formats = await original<typeof import('@gladoffice/viewer-video/formats')>()
  return {
    ...formats,
    CONTAINERS: formats.CONTAINERS.map((c) => (c.id === 'mp4' ? { ...c, codecs: ['vp9'] } : c)),
  }
})

class FakeFrame {
  format = 'RGBA'
  codedWidth = 16
  codedHeight = 16
  displayWidth = 16
  displayHeight = 16
  duration = 500_000
  colorSpace = {}
  constructor(public timestamp: number) {}
  clone() {
    return this
  }
  close() {}
}

vi.mock('@gladoffice/scene3d-core/render', () => ({
  frameSchedule: () => ({ count: 2 }),
  async *renderFrames() {
    for (let index = 0; index < 2; index++) yield { frame: new FakeFrame(index * 500_000), index }
  },
}))

class FakeVp9 extends CustomVideoEncoder {
  static override supports(codec: string) {
    return codec === 'vp9'
  }
  init() {}
  encode(sample: { timestamp: number; duration: number }) {
    this.onPacket(new EncodedPacket(new Uint8Array([1, 2, 3, 4]), 'key', sample.timestamp, 0.5), {
      decoderConfig: { codec: 'vp09.00.10.08', codedWidth: 16, codedHeight: 16 },
    })
  }
  flush() {}
  close() {}
}
registerEncoder(FakeVp9)

afterEach(() => void vi.unstubAllGlobals())

it('a 3D video as MP4 carries no export time', async () => {
  vi.stubGlobal('VideoFrame', FakeFrame)
  const env = { webcodecs: true, canEncode: async () => true }
  const format = (await exportFormats(env, 1)).find((f) => f.id === 'mp4')!
  const request = { format, width: 16, height: 16, fps: 2 }
  const player = { duration: 1 } as Parameters<typeof exportVideo>[1]
  const { bytes } = await exportVideo({} as never, player, request, env)
  const file = Buffer.from(bytes)
  for (const box of ['mvhd', 'tkhd', 'mdhd'])
    // version 0: the creation and modification times are the 8 bytes after version and flags
    expect(file.readBigUInt64BE(file.indexOf(box) + 8), box).toBe(0n)
})
