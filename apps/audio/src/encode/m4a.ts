// SPDX-License-Identifier: Apache-2.0
/** M4A: AAC-LC from the browser's WebCodecs encoder in our own MP4 writer. */
import { remap, resample, type Channels } from '@gladoffice/audio-core'
import { aacConfig, AAC_BITRATE } from '../formats'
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
  const { runEncoder } = await import('./webcodecs')
  // an empty document is encoded as one frame of silence: WebKit's encoder gives no packet
  // for no frames, and the file still says it holds none (docs/spec/audio.md, Formats)
  const input = frames ? pcm : pcm.map(() => new Float32Array(1024))
  const { packets, description } = await runEncoder(config, input, 1024, 0, progress)
  // an encoder that stamps its priming before zero says how much to skip; else none
  const priming = Math.max(0, Math.round((-(packets[0]?.timestamp ?? 0) * config.sampleRate) / 1e6))
  // keep only the packets the heard frames need
  const needed = Math.ceil((frames + priming) / 1024)
  return muxM4a({
    packets: packets.slice(0, Math.max(needed, 1)).map((p) => p.data),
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
