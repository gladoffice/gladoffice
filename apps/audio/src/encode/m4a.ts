// SPDX-License-Identifier: Apache-2.0
/**
 * M4A: AAC-LC from the browser's WebCodecs encoder, else from the bundled fdk-aac-free one
 * (`@gladoffice/audio-core/encoders/m4a`, docs/spec/audio.md, Formats), in our own MP4
 * writer.
 */
import { remap, resample, type Channels } from '@gladoffice/audio-core'
import { aacConfig, encodes } from './save'

/** `progress` hears the share encoded as the frames go in */
export async function encodeM4a(
  channels: Channels,
  rate: number,
  progress?: (share: number) => void,
): Promise<Uint8Array> {
  const config = aacConfig(rate, channels.length)
  const pcm = resample(remap(channels, config.numberOfChannels), rate, config.sampleRate)
  const { encodeM4aPcm, muxAac } = await import('@gladoffice/audio-core/encoders/m4a')
  if (!(await encodes(config)))
    return encodeM4aPcm(pcm, config.sampleRate, progress ? { progress } : {})
  const frames = pcm[0]?.length ?? 0
  // an empty document is encoded as one frame of silence: WebKit's encoder gives no packet
  // for no frames, and the file still says it holds none (docs/spec/audio.md, Formats)
  const input = frames ? pcm : pcm.map(() => new Float32Array(1024))
  const { runEncoder } = await import('./webcodecs')
  let encoded: Awaited<ReturnType<typeof runEncoder>>
  try {
    encoded = await runEncoder(config, input, 1024, 0, progress)
  } catch (error) {
    // Windows' encoder takes the settings, then fails its flush on one frame of silence
    if ((error as Error | undefined)?.name === 'AbortError') throw error
    return encodeM4aPcm(pcm, config.sampleRate, progress ? { progress } : {})
  }
  // an encoder that stamps its priming before zero says how much to skip; else none
  const first = encoded.packets[0]?.timestamp ?? 0
  return muxAac({
    packets: encoded.packets.map((p) => p.data),
    asc: encoded.description,
    priming: Math.max(0, Math.round((-first * config.sampleRate) / 1e6)),
    frames,
    sampleRate: config.sampleRate,
    channels: config.numberOfChannels,
  })
}
