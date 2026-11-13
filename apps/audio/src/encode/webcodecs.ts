// SPDX-License-Identifier: Apache-2.0
/** The browser's AudioEncoder over planar float channels, one `frame`-sized AudioData at a time. */
import type { Channels } from '@gladoffice/audio-core'

interface Encoded {
  packets: { data: Uint8Array; timestamp: number }[]
  /** the decoder configuration the encoder gave (AudioSpecificConfig, OpusHead) */
  description?: Uint8Array
}

export async function runEncoder(
  config: AudioEncoderConfig,
  channels: Channels,
  frame: number,
  /** frames of silence after the end, for the encoder's lookahead */
  tail: number,
  /** hears the share encoded as the frames go in */
  progress?: (share: number) => void,
): Promise<Encoded> {
  const result: Encoded = { packets: [] }
  let failure: Error | undefined
  const encoder = new AudioEncoder({
    output(chunk, metadata) {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      const description = metadata?.decoderConfig?.description
      if (description && !result.description)
        result.description = ArrayBuffer.isView(description)
          ? new Uint8Array(
              description.buffer,
              description.byteOffset,
              description.byteLength,
            ).slice()
          : new Uint8Array(description).slice()
      result.packets.push({ data, timestamp: chunk.timestamp })
    },
    error(error) {
      failure = error
    },
  })
  try {
    encoder.configure(config)
    const count = channels.length
    const rate = config.sampleRate
    const length = channels[0]?.length ?? 0
    const end = Math.ceil((length + tail) / frame) * frame
    for (let offset = 0; offset < end; offset += frame) {
      const data = new Float32Array(frame * count)
      channels.forEach((c, i) => data.set(c.subarray(offset, offset + frame), i * frame))
      const audio = new AudioData({
        format: 'f32-planar',
        sampleRate: rate,
        numberOfFrames: frame,
        numberOfChannels: count,
        timestamp: Math.round((offset * 1e6) / rate),
        data,
      })
      try {
        encoder.encode(audio)
      } finally {
        audio.close()
      }
      while (encoder.encodeQueueSize > 16 && !failure) await new Promise((r) => setTimeout(r, 0))
      if (failure) throw failure
      progress?.(Math.min(1, (offset + frame) / end))
    }
    await encoder.flush()
    if (failure) throw failure
    if (!result.packets.length) throw new Error('The encoder returned no audio.')
    return result
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
}
