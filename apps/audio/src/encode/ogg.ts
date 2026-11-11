// SPDX-License-Identifier: Apache-2.0
/** Ogg Opus: the browser's WebCodecs Opus encoder in our own Ogg pages (as the music editor writes them). */
import { remap, resample, type Channels } from '@gladoffice/audio-core'
import { opusConfig } from '../formats'
import { muxOpus, type OpusPacket } from './ogg-mux'

/** the samples an Opus packet decodes to, from its TOC byte (RFC 6716 section 3.1) */
function packetSamples(data: Uint8Array): number {
  const config = data[0]! >> 3
  const frame =
    config >= 16
      ? 120 << (config & 3)
      : config >= 12
        ? 480 << (config & 1)
        : [480, 960, 1920, 2880][config & 3]!
  const code = data[0]! & 3
  return frame * (code === 0 ? 1 : code === 3 ? data[1]! & 63 : 2)
}

export async function encodeOgg(channels: Channels, rate: number): Promise<Uint8Array> {
  const config = {
    ...opusConfig(channels.length),
    opus: { format: 'ogg', frameDuration: 20000 },
  } as AudioEncoderConfig
  const pcm = resample(remap(channels, config.numberOfChannels), rate, 48000)
  const frames = pcm[0]?.length ?? 0
  const { runEncoder } = await import('./webcodecs')
  const { packets: raw, description } = await runEncoder(config, pcm, 960, 960)
  let preSkip = Math.max(0, Math.round((-raw[0]!.timestamp * 48000) / 1e6))
  if (description && new TextDecoder().decode(description.subarray(0, 8)) === 'OpusHead')
    preSkip = new DataView(description.buffer, description.byteOffset).getUint16(10, true)
  const packets: OpusPacket[] = raw.map((p) => ({ data: p.data, samples: packetSamples(p.data) }))
  // drop whole padding packets past the end; only the last may be trimmed by the granule
  let total = packets.reduce((n, p) => n + p.samples, 0)
  while (packets.length > 1 && total - packets.at(-1)!.samples >= preSkip + frames)
    total -= packets.pop()!.samples
  return muxOpus(packets, preSkip, frames, config.numberOfChannels)
}
