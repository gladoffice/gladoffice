// SPDX-License-Identifier: Apache-2.0
/**
 * M4A: AAC-LC from the browser's WebCodecs encoder, else from the bundled fdk-aac-free one
 * (`@gladoffice/audio-core/encoders/fdk-aac`, docs/spec/audio.md, Formats), in our own MP4
 * writer.
 */
import { remap, resample, type Channels } from '@gladoffice/audio-core'
import { aacConfig, AAC_BITRATE, encodes } from '../formats'
import { aacConfigBytes, muxM4a } from './mp4-mux'

/** `progress` hears the share encoded as the frames go in */
export async function encodeM4a(
  channels: Channels,
  rate: number,
  progress?: (share: number) => void,
): Promise<Uint8Array> {
  const config = aacConfig(rate, channels.length)
  const pcm = resample(remap(channels, config.numberOfChannels), rate, config.sampleRate)
  const frames = pcm[0]?.length ?? 0
  // an empty document is encoded as one frame of silence: WebKit's encoder gives no packet
  // for no frames, and the file still says it holds none (docs/spec/audio.md, Formats)
  const input = frames ? pcm : pcm.map(() => new Float32Array(1024))
  let packets: Uint8Array[]
  let description: Uint8Array | undefined
  let priming: number
  if (await encodes(config)) {
    const { runEncoder } = await import('./webcodecs')
    const encoded = await runEncoder(config, input, 1024, 0, progress)
    packets = encoded.packets.map((p) => p.data)
    description = encoded.description
    // an encoder that stamps its priming before zero says how much to skip; else none
    const first = encoded.packets[0]?.timestamp ?? 0
    priming = Math.max(0, Math.round((-first * config.sampleRate) / 1e6))
  } else {
    const { encodeAacPcm } = await import('@gladoffice/audio-core/encoders/fdk-aac')
    const encoded = await encodeAacPcm(input, config.sampleRate, {
      bitrate: AAC_BITRATE,
      ...(progress ? { progress } : {}),
    })
    packets = encoded.packets
    description = encoded.asc
    priming = encoded.delay
  }
  // keep only the packets the heard frames need
  const needed = Math.ceil((frames + priming) / 1024)
  return muxM4a({
    packets: packets.slice(0, Math.max(needed, 1)),
    packetFrames: 1024,
    sampleRate: config.sampleRate,
    channels: config.numberOfChannels,
    config: description?.length
      ? description
      : aacConfigBytes(config.sampleRate, config.numberOfChannels),
    priming,
    frames,
    bitrate: AAC_BITRATE,
  })
}
