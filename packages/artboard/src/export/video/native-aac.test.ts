// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// The export's MP4 sound through the browser's own AAC encoder (docs/spec/video.md, 4). Our
// Chromium has none, so stand-ins take WebCodecs' place around the real sink and the real MP4
// writer. They prove what the encoder is asked for and what is done with its packets, not that
// a real encoder takes the configuration, its priming, nor how the sound plays.
import { BlobSource, EncodedPacketSink, Input, MP4 } from 'mediabunny'
import { afterEach, expect, it, vi } from 'vitest'
import { RATE } from './audio-mix'
import { webCodecsSink } from './encoder'

const bundled = vi.hoisted(() => ({ asked: 0 }))
vi.mock('@gladoffice/audio-core/encoders/aac-fallback', () => ({
  registerAacFallback: async () => {
    bundled.asked++
    return true
  },
}))

afterEach(() => vi.unstubAllGlobals())

const AAC_FRAME = 1024
/** AudioSpecificConfig: AAC-LC, 48 kHz, stereo */
const AAC_LC = Uint8Array.of(0x11, 0x90)
/** an avcC with a baseline SPS and a PPS; nothing decodes the pictures */
const AVCC = Uint8Array.of(
  ...[1, 0x42, 0, 0x1e, 0xff, 0xe1, 0, 8, 0x67, 0x42, 0, 0x1e, 0xda, 0x01, 0x40, 0x16],
  ...[1, 0, 4, 0x68, 0xce, 0x3c, 0x80],
)

class Chunk {
  byteLength: number
  constructor(
    public type: string,
    public timestamp: number,
    public duration: number,
    private data: Uint8Array,
  ) {
    this.byteLength = data.length
  }
  copyTo(target: Uint8Array) {
    target.set(this.data)
  }
}
class VideoChunk extends Chunk {}
class AudioChunk extends Chunk {}
/** a VideoFrame or an AudioData: what it was made with */
class Media {
  constructor(
    public data: unknown,
    public init: Record<string, number>,
  ) {}
  get timestamp() {
    return this.init.timestamp!
  }
  close() {}
}
type Init = { output(chunk: Chunk, meta?: unknown): void }

/** WebCodecs whose AAC packets hold the first left and right, the last left and the count of
 * the samples they were made of */
function standIns() {
  const asked: Record<string, unknown>[] = []
  class Encoder {
    state = 'configured'
    encodeQueueSize = 0
    static isConfigSupported = async (config: object) => ({ supported: true, config })
    constructor(protected init: Init) {}
    configure(_config: Record<string, unknown>) {}
    async flush() {}
    close() {
      this.state = 'closed'
    }
  }
  vi.stubGlobal('EncodedVideoChunk', VideoChunk)
  vi.stubGlobal('EncodedAudioChunk', AudioChunk)
  vi.stubGlobal('VideoFrame', Media)
  vi.stubGlobal(
    'AudioData',
    class extends Media {
      constructor(init: Record<string, number> & { data: ArrayBuffer }) {
        super(new Float32Array(init.data), init)
      }
    },
  )
  vi.stubGlobal(
    'VideoEncoder',
    class extends Encoder {
      encode(frame: Media) {
        this.init.output(
          new VideoChunk('key', frame.timestamp, 1e5, Uint8Array.of(0, 0, 0, 1, 5)),
          {
            decoderConfig: {
              codec: 'avc1.42001e',
              codedWidth: 16,
              codedHeight: 16,
              description: AVCC,
            },
          },
        )
      }
    },
  )
  vi.stubGlobal(
    'AudioEncoder',
    class extends Encoder {
      #held: [number, number][] = []
      #written = 0
      #taken = 0
      override configure(config: Record<string, unknown>) {
        asked.push(config)
      }
      encode(audio: Media) {
        const samples = audio.data as Float32Array
        const n = audio.init.numberOfFrames!
        // each piece follows the one before it, without a gap
        expect(audio.timestamp).toBeCloseTo((this.#taken * 1e6) / RATE, -1)
        this.#taken += n
        for (let i = 0; i < n; i++) this.#held.push([samples[i]!, samples[n + i]!])
        while (this.#held.length >= AAC_FRAME) this.#write()
      }
      // a last packet is whole, its end silent, as an encoder's is
      override async flush() {
        if (this.#held.length) this.#write()
      }
      #write() {
        const part = this.#held.splice(0, AAC_FRAME)
        const data = new Uint8Array(
          Float32Array.of(...part[0]!, part.at(-1)![0], part.length).buffer,
        )
        const us = (frames: number) => Math.round((frames * 1e6) / RATE)
        this.init.output(
          new AudioChunk('key', us(this.#written), us(AAC_FRAME), data),
          this.#written
            ? undefined
            : {
                decoderConfig: {
                  codec: 'mp4a.40.2',
                  sampleRate: RATE,
                  numberOfChannels: 2,
                  description: AAC_LC,
                },
              },
        )
        this.#written += AAC_FRAME
      }
    },
  )
  return asked
}

it("an MP4's sound is written by the browser's own AAC encoder, whole and in order", async () => {
  const asked = standIns()
  const canvas = {
    width: 16,
    height: 16,
    getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(16 * 16 * 4) }) }),
  } as unknown as OffscreenCanvas
  // half a second: 23 whole AAC frames and a part of one
  const frames = RATE / 2
  const left = Float32Array.from({ length: frames }, (_, i) => i / RATE)
  const onNote = vi.fn()
  const sink = await webCodecsSink(
    canvas,
    { kind: 'webcodecs', container: 'mp4', codec: 'avc', fallback: false },
    10,
    {
      codec: 'aac',
      sounds: [
        {
          role: 'track',
          name: 'Ramp',
          src: 'ramp',
          start: 0,
          offset: 0,
          volume: 1,
          fadeIn: 0,
          fadeOut: 0,
          loop: false,
        },
      ],
      sources: [['ramp', [left, left.map((value) => -value)]]],
      frames,
    },
    'high',
    undefined,
    onNote,
  )
  for (let n = 0; n < 5; n++) await sink.add(n)
  const { blob, ext } = await sink.finish()
  expect(ext).toBe('mp4')
  expect(asked).toEqual([
    expect.objectContaining({
      codec: 'mp4a.40.2',
      sampleRate: RATE,
      numberOfChannels: 2,
      bitrate: 192_000,
    }),
  ])
  // the browser's: the bundled encoder is not even loaded, and no notice is due
  expect(bundled.asked).toBe(0)
  expect(onNote).not.toHaveBeenCalled()

  const track = (await new Input({
    source: new BlobSource(blob),
    formats: [MP4],
  }).getPrimaryAudioTrack())!
  expect(track.codec).toBe('aac')
  expect(track.numberOfChannels).toBe(2)
  expect(track.sampleRate).toBe(RATE)
  expect([...new Uint8Array((await track.getDecoderConfig())!.description as Uint8Array)]).toEqual([
    ...AAC_LC,
  ])
  let count = 0
  for await (const packet of new EncodedPacketSink(track).packets()) {
    expect(packet.timestamp).toBeCloseTo((count * AAC_FRAME) / RATE, 5)
    const [l, r, last, samples] = new Float32Array(packet.data.slice().buffer)
    const held = Math.min(AAC_FRAME, frames - count * AAC_FRAME)
    expect(samples).toBe(held)
    expect(last).toBeCloseTo((count * AAC_FRAME + held - 1) / RATE, 5)
    expect(l).toBeCloseTo((count * AAC_FRAME) / RATE, 5)
    expect(r).toBeCloseTo(-l!, 5)
    count++
  }
  expect(count).toBe(24)
})
