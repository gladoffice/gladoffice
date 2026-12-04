// SPDX-License-Identifier: Apache-2.0
// OpenH264 from Cisco in the video export (docs/spec/desktop.md, OpenH264 from Cisco).
import { describe, expect, it } from 'vitest'
import { CustomVideoEncoder, EncodedPacket, VideoSample } from 'mediabunny'
import type { DesktopOpenH264, OpenH264Status } from '@gladoffice/platform/desktop-openh264'
import {
  chooseEncoder,
  OPENH264_HINT,
  videoSourceOptions,
  type EncoderEnv,
  type VideoCodecId,
} from './encoder'
import {
  avcCodec,
  encoderClass,
  nativeH264,
  openH264Env,
  openH264Fits,
  openH264Note,
  runsOnPage,
} from './openh264'
import { videoNotice } from '../../components/dialogs/export-formats'

const env = (codecs: VideoCodecId[], openh264: boolean | undefined): EncoderEnv => ({
  webcodecs: true,
  canEncode: async (codec) => codecs.includes(codec),
  ...(openh264 === undefined
    ? {}
    : { openh264: { ready: async () => openh264, state: () => (openh264 ? 'ready' : 'off') } }),
})

const status = (s: Partial<OpenH264Status>): OpenH264Status => ({
  available: true,
  on: false,
  ready: false,
  version: '2.7.0',
  error: null,
  ...s,
})

function fakeHost(answers: OpenH264Status[] = []) {
  const calls: unknown[] = []
  let frames = 0
  const host: DesktopOpenH264 = {
    status: async () => (calls.push('status'), answers.shift() ?? status({})),
    enable: async () => (calls.push('enable'), answers.shift() ?? status({})),
    refresh: async () => (calls.push('refresh'), answers.shift() ?? status({})),
    disable: async () => status({}),
    start: async (s) => (calls.push(['start', s]), 3),
    encode: async (session, i420, key, ms) => {
      calls.push(['encode', session, i420.length, key, ms])
      return frames++ === 0
        ? {
            key: true,
            // SPS (Constrained Baseline, level 3.1), PPS, IDR slice
            data: new Uint8Array([
              0, 0, 0, 1, 0x67, 0x42, 0xc0, 0x1f, 0, 0, 0, 1, 0x68, 0xce, 0, 0, 0, 1, 0x65, 0x88,
            ]),
          }
        : { key: false, data: new Uint8Array([0, 0, 0, 1, 0x41, 0x9a]) }
    },
    finish: async (session) => void calls.push(['finish', session]),
    licence: async () => undefined,
  }
  return { host, calls }
}

describe('OpenH264 in the export', () => {
  it('MP4 uses OpenH264 only when WebCodecs cannot write H.264', async () => {
    expect(await chooseEncoder('mp4', env(['avc', 'vp9'], true))).toEqual({
      kind: 'webcodecs',
      container: 'mp4',
      codec: 'avc',
      fallback: false,
    })
    expect(await chooseEncoder('mp4', env(['vp9'], true))).toEqual({
      kind: 'webcodecs',
      container: 'mp4',
      codec: 'avc',
      fallback: false,
      openh264: true,
    })
    expect(await chooseEncoder('mp4', env(['vp9'], false))).toMatchObject({
      container: 'webm',
      fallback: true,
    })
    expect(await chooseEncoder('mp4', env(['vp9'], undefined))).toMatchObject({ container: 'webm' })
  })

  it('WebM never uses OpenH264', async () => {
    let asked = false
    const e: EncoderEnv = {
      ...env(['vp9'], true),
      openh264: { ready: async () => ((asked = true), true), state: () => 'ready' },
    }
    expect(await chooseEncoder('webm', e)).toMatchObject({ container: 'webm', codec: 'vp9' })
    expect(asked).toBe(false)
    // a browser that writes no WebM at all still gets MP4 from WebCodecs, never from OpenH264
    expect(await chooseEncoder('webm', env([], true))).toBeNull()
  })

  it('downloads the pinned file when the switch is on but the file is missing', async () => {
    const { host, calls } = fakeHost([status({ on: true }), status({ on: true, ready: true })])
    const e = openH264Env(host)!
    expect(await e.ready()).toBe(true)
    expect(e.state()).toBe('ready')
    // the export's refresh, never `enable`: it cannot give consent back after a turning off
    expect(calls).toEqual(['status', 'refresh'])
    const off = openH264Env(fakeHost([status({})]).host)!
    expect(await off.ready()).toBe(false)
    expect(off.state()).toBe('off')
    const failed = openH264Env(fakeHost([status({ on: true, error: 'offline' })]).host)!
    expect(await failed.ready()).toBe(false)
    expect(failed.state()).toBe('failed')
    const elsewhere = openH264Env(fakeHost([status({ available: false })]).host)!
    expect(await elsewhere.ready()).toBe(false)
    expect(elsewhere.state()).toBe('unknown')
    expect(openH264Env(null)).toBeUndefined()
  })

  it('the custom encoder hands Mediabunny Annex B packets with the decoder config first', async () => {
    const { host, calls } = fakeHost()
    const Encoder = encoderClass(CustomVideoEncoder, EncodedPacket, () => host)
    const avc = {
      codec: 'avc1.640028',
      width: 4,
      height: 2,
      bitrate: 2_000_000,
      contentHint: OPENH264_HINT,
    }
    expect(Encoder.supports('avc', avc)).toBe(true)
    expect(Encoder.supports('vp9', { ...avc, codec: 'vp09.00.10.08' })).toBe(false)
    expect(encoderClass(CustomVideoEncoder, EncodedPacket, () => null).supports('avc', avc)).toBe(
      false,
    )
    const encoder = new Encoder() as unknown as {
      config: VideoEncoderConfig
      onPacket: (p: EncodedPacket, meta?: EncodedVideoChunkMetadata) => void
      init(): Promise<void>
      encode(s: VideoSample, o: VideoEncoderEncodeOptions): Promise<void>
      flush(): Promise<void>
      close(): Promise<void>
    }
    const packets: [EncodedPacket, EncodedVideoChunkMetadata | undefined][] = []
    Object.assign(encoder, {
      config: { codec: 'avc1.640028', width: 4, height: 2, bitrate: 2_000_000, framerate: 30 },
      onPacket: (p: EncodedPacket, meta?: EncodedVideoChunkMetadata) => packets.push([p, meta]),
    })
    await encoder.init()
    const frame = (n: number) =>
      new VideoSample(new Uint8Array(12).fill(n), {
        format: 'I420',
        codedWidth: 4,
        codedHeight: 2,
        timestamp: n / 30,
        duration: 1 / 30,
      })
    await encoder.encode(frame(0), { keyFrame: true })
    await encoder.encode(frame(1), {})
    await encoder.flush()
    await encoder.close()
    expect(calls).toEqual([
      ['start', { width: 4, height: 2, fps: 30, bitrate: 2_000_000 }],
      ['encode', 3, 12, true, 0],
      ['encode', 3, 12, false, 33.333333333333336],
      ['finish', 3],
    ])
    expect(packets).toHaveLength(2)
    const [first, meta] = packets[0]!
    expect(first.type).toBe('key')
    expect([...first.data.subarray(0, 5)]).toEqual([0, 0, 0, 1, 0x67])
    expect(meta?.decoderConfig).toMatchObject({
      codec: 'avc1.42c01f',
      codedWidth: 4,
      codedHeight: 2,
    })
    expect(packets[1]![0].type).toBe('delta')
    expect(packets[1]![0].timestamp).toBeCloseTo(1 / 30)
    expect(packets[1]![1]).toBeUndefined()
  })

  it('names the codec from the SPS', () => {
    expect(avcCodec(new Uint8Array([0, 0, 1, 0x67, 0x42, 0xc0, 0x28]))).toBe('avc1.42c028')
    expect(avcCodec(new Uint8Array([0, 0, 0, 1, 0x65, 0x88]))).toBe('avc1.42c01f')
  })

  it('an OpenH264 export names Cisco in the notice', () => {
    const choice = {
      kind: 'webcodecs',
      container: 'mp4',
      codec: 'avc',
      fallback: false,
      openh264: true,
    } as const
    expect(openH264Note('mp4', choice, 'ready')).toBe('openh264')
    expect(videoNotice(['openh264'], [], [], 'mp4', 'mp4')).toBe(
      'Exported. Encoded with OpenH264 Video Codec provided by Cisco Systems, Inc.',
    )
  })

  it('the notice offers the switch when MP4 fell back and OpenH264 is off', () => {
    const webm = { kind: 'webcodecs', container: 'webm', codec: 'vp9', fallback: true } as const
    expect(openH264Note('mp4', webm, 'off')).toBe('openh264-offer')
    expect(openH264Note('webm', { ...webm, fallback: false }, 'off')).toBeNull()
    expect(openH264Note('mp4', webm, 'unknown')).toBeNull()
    expect(videoNotice(['fallback', 'openh264-offer'], [], [], 'webm', 'mp4')).toContain(
      'Or turn on “OpenH264 Video Codec provided by Cisco Systems, Inc.” in Settings › Video export to write MP4.',
    )
    // with the Linux install advice the offer is the alternative to it, so it comes last
    const help = { command: 'sudo apt install gstreamer1.0-plugins-bad', aac: true }
    const text = videoNotice(['fallback', 'no-h264', 'openh264-offer'], [], [], 'webm', 'mp4', help)
    expect(text.indexOf('Or turn on')).toBeGreaterThan(text.indexOf('apt install'))
    expect(text.endsWith('to write MP4.')).toBe(true)
  })

  it('the notice says OpenH264 could not be used when it is on but failed', () => {
    const webm = { kind: 'webcodecs', container: 'webm', codec: 'vp9', fallback: true } as const
    expect(openH264Note('mp4', webm, 'failed')).toBe('openh264-unavailable')
    expect(videoNotice(['openh264-unavailable'], [], [], 'webm', 'mp4')).toContain(
      'OpenH264 from Cisco could not be downloaded or loaded, so it was not used; see Settings › Video export.',
    )
  })

  it('takes the bitrate candidate, so the quality setting reaches the encoder', () => {
    const Encoder = encoderClass(CustomVideoEncoder, EncodedPacket, () => fakeHost().host)
    const base = { codec: 'avc1.640028', width: 4, height: 2, contentHint: OPENH264_HINT }
    // Mediabunny offers a quantizer candidate first (no bitrate), then the preset's bitrate
    expect(Encoder.supports('avc', { ...base, bitrateMode: 'quantizer' })).toBe(false)
    expect(Encoder.supports('avc', { ...base, bitrate: 6_000_000, bitrateMode: 'variable' })).toBe(
      true,
    )
  })

  it("another export's capability probe never sees the encoder, so no answer is cached wrong", () => {
    const Encoder = encoderClass(CustomVideoEncoder, EncodedPacket, () => fakeHost().host)
    // what Mediabunny's canEncodeVideo asks (and caches): no hint, so not this export's encoder
    const probe = { codec: 'avc1.42001f', width: 1280, height: 720, bitrate: 6_000_000 }
    expect(Encoder.supports('avc', probe)).toBe(false)
    expect(Encoder.supports('avc', { ...probe, contentHint: OPENH264_HINT })).toBe(true)
    // and the export that chose OpenH264 asks with the hint; any other export without it
    const native = {
      kind: 'webcodecs',
      container: 'mp4',
      codec: 'avc',
      fallback: false,
      openh264: true,
    } as const
    expect(videoSourceOptions(native, 5)).toMatchObject({
      codec: 'avc',
      contentHint: OPENH264_HINT,
    })
    expect(videoSourceOptions({ ...native, openh264: undefined }, 5)).not.toHaveProperty(
      'contentHint',
    )
  })

  it('MP4 uses a ready OpenH264 where the browser has no VideoEncoder', async () => {
    const e: EncoderEnv = {
      webcodecs: false,
      canEncode: async () => false,
      openh264: { ready: async () => true, state: () => 'ready' },
    }
    expect(await chooseEncoder('mp4', e)).toEqual({
      kind: 'webcodecs',
      container: 'mp4',
      codec: 'avc',
      fallback: false,
      openh264: true,
    })
  })

  it('a size OpenH264 cannot encode is left to WebM', () => {
    expect(openH264Fits(1920, 1080)).toBe(true)
    expect(openH264Fits(3840, 2160)).toBe(true)
    expect(openH264Fits(4320, 1080)).toBe(false)
    expect(openH264Fits(1281, 720)).toBe(false)
    // OpenH264 2.7.0: at most 36,864 macroblocks, at least 16 px a side
    expect(openH264Fits(4096, 2304)).toBe(true)
    expect(openH264Fits(4096, 4096)).toBe(false)
    expect(openH264Fits(128, 8)).toBe(false)
    expect(openH264Fits(16, 16)).toBe(true)
    const { host } = fakeHost()
    expect(nativeH264(4320, 1080, undefined, host)).toBeUndefined()
    expect(nativeH264(1280, 720, undefined, host)).toBeDefined()
  })

  it('Cancel does not wait for a download from Cisco', async () => {
    const host = { ...fakeHost().host, status: () => new Promise<OpenH264Status>(() => {}) }
    const controller = new AbortController()
    const waiting = openH264Env(host, controller.signal)!.ready()
    controller.abort()
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('an OpenH264 export runs on the page and names Cisco in the notice', () => {
    const native = {
      kind: 'webcodecs',
      container: 'mp4',
      codec: 'avc',
      fallback: false,
      openh264: true,
    } as const
    // a worker has no IPC to the app
    expect(runsOnPage(native)).toBe(true)
    expect(runsOnPage({ ...native, openh264: undefined })).toBe(false)
    expect(
      runsOnPage({ kind: 'recorder', container: 'webm', mime: 'video/webm', fallback: false }),
    ).toBe(true)
    expect(videoNotice([openH264Note('mp4', native, 'ready')!], [], [], 'mp4', 'mp4')).toBe(
      'Exported. Encoded with OpenH264 Video Codec provided by Cisco Systems, Inc.',
    )
  })
})
