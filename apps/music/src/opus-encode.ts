// SPDX-License-Identifier: Apache-2.0
import type { StereoBuffer } from '@gladoffice/music-core'
import { resampleStereo } from './audio-resample'
import { muxOpus, type OpusPacket } from './ogg-mux'

export const OPUS_CONFIG = {
  codec: 'opus',
  sampleRate: 48000,
  numberOfChannels: 2,
  bitrate: 160000,
  opus: { format: 'ogg', frameDuration: 20000 },
} as const

export async function supportsOpus(): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return false
  try {
    return !!(await AudioEncoder.isConfigSupported(OPUS_CONFIG)).supported
  } catch {
    return false
  }
}

export async function encodeOpus(buffer: StereoBuffer): Promise<Uint8Array> {
  if (!(await supportsOpus()))
    throw new Error('This browser cannot encode Ogg Opus. Choose MP3 or WAV instead.')
  const pcm = resampleStereo(buffer, 48000)
  if (!pcm.left.length) throw new Error('There is no audio to export. Add notes and try again.')
  const packets: OpusPacket[] = []
  let preSkip: number | undefined
  let failure: Error | undefined
  const encoder = new AudioEncoder({
    output(chunk, metadata) {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      const description = metadata?.decoderConfig?.description
      if (description) {
        const bytes = ArrayBuffer.isView(description)
          ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
          : new Uint8Array(description)
        if (new TextDecoder().decode(bytes.subarray(0, 8)) === 'OpusHead')
          preSkip = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(
            10,
            true,
          )
      }
      preSkip ??= Math.max(0, Math.round((-chunk.timestamp * 48000) / 1e6))
      // RFC 6716 section 3.1: packet TOC gives actual decoded samples, including padding.
      const config = data[0]! >> 3
      const frameSamples =
        config >= 16
          ? 120 << (config & 3)
          : config >= 12
            ? 480 << (config & 1)
            : [480, 960, 1920, 2880][config & 3]!
      const code = data[0]! & 3
      const count = code === 0 ? 1 : code === 3 ? data[1]! & 63 : 2
      packets.push({ data, samples: frameSamples * count })
    },
    error(error) {
      failure = error
    },
  })
  try {
    encoder.configure(OPUS_CONFIG)
    // One extra frame ensures the encoder's lookahead and final input samples are emitted.
    const end = Math.ceil((pcm.left.length + 960) / 960) * 960
    for (let offset = 0; offset < end; offset += 960) {
      const data = new Float32Array(1920)
      data.set(pcm.left.subarray(offset, offset + 960))
      data.set(pcm.right.subarray(offset, offset + 960), 960)
      const audio = new AudioData({
        format: 'f32-planar',
        sampleRate: 48000,
        numberOfFrames: 960,
        numberOfChannels: 2,
        timestamp: Math.round((offset * 1e6) / 48000),
        data,
      })
      try {
        encoder.encode(audio)
      } finally {
        audio.close()
      }
      while (encoder.encodeQueueSize > 16 && !failure)
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
      if (failure) throw failure
    }
    await encoder.flush()
    if (failure) throw failure
    if (!packets.length) throw new Error('The Opus encoder returned no audio. Choose WAV instead.')
    // Drop extra complete padding packets; only the final packet may be trimmed by EOS.
    let samples = packets.reduce((total, packet) => total + packet.samples, 0)
    const target = (preSkip ?? 0) + pcm.left.length
    while (packets.length > 1 && samples - packets.at(-1)!.samples >= target)
      samples -= packets.pop()!.samples
    if (samples < target)
      throw new Error('The Opus encoder cut the audio short. Choose WAV instead.')
    return muxOpus(packets, preSkip ?? 0, pcm.left.length)
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
}
