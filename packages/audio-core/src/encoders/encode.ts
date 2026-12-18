// SPDX-License-Identifier: Apache-2.0
/**
 * One encode path for the Audio and Music editors and the CLI (docs/spec/audio.md, One encode
 * path): WAV, FLAC, MP3 and M4A from float channels. The FLAC, MP3 and AAC encoders load on
 * use; M4A here is the bundled AAC encoder's (`m4a.ts`; the editors use the browser's AAC
 * encoder first). Ogg Opus needs the browser's WebCodecs and stays with the editors.
 */
import type { StereoBuffer } from '@gladoffice/music-core'
import type { Channels } from '../model'
import { remap, resample } from '../resample'
import { writeWav } from '../wav'
import type { Mp3Buffer } from './mp3'

export type EncodeFormat = 'wav' | 'flac' | 'mp3' | 'm4a'

/** the MPEG-1 layer III rates; MP3 resamples any other rate to 48 kHz */
const MP3_RATES = [32000, 44100, 48000]
/** with MPEG-2's and 2.5's, the rates an MP3 written back into itself keeps */
const MP3_OWN_RATES = [8000, 11025, 12000, 16000, 22050, 24000, ...MP3_RATES]

/** stereo at one of `rates` (else 48 kHz), as the shared MP3 and Opus encoders take it */
export function stereo(channels: Channels, rate: number, rates: number[]): StereoBuffer {
  const to = rates.includes(rate) ? rate : 48000
  const [left, right] = resample(remap(channels, 2), rate, to) as [Float32Array, Float32Array]
  return { left, right, sampleRate: to }
}

/**
 * What an MP3 encode takes (docs/spec/audio.md, Bitrate): stereo at an MPEG-1 rate, or with
 * `inPlace` (a file written back into itself) the sound's own one or two channels at any
 * MPEG rate, so a mono 22.05 kHz voice memo stays one
 */
function mp3Buffer(channels: Channels, rate: number, inPlace: boolean): Mp3Buffer {
  if (!inPlace || channels.length > 1) return stereo(channels, rate, mp3Rates(inPlace))
  const to = MP3_OWN_RATES.includes(rate) ? rate : 48000
  return { left: resample(channels, rate, to)[0]!, sampleRate: to }
}

function mp3Rates(inPlace: boolean) {
  return inPlace ? MP3_OWN_RATES : MP3_RATES
}

/** 1 GiB of interleaved stereo f32, about 46 minutes at 48 kHz (MAX_BYTES in native/mp3.rs) */
export const NATIVE_MP3_FRAMES = 1 << 27

/**
 * The desktop app's native MP3 call for what `encodeAudio` encodes as MP3 (the same
 * channels, rate and bitrate): the editors run it with `invokeNative` and
 * `withNativeFallback` (docs/spec/native-compute.md, MP3 encoding). Null at a rate that
 * encode does not keep: resampling a long sound would hold the page, so the editor's Worker
 * encodes it. Null too past NATIVE_MP3_FRAMES, where the page's interleaved copy and the
 * app's samples would hold more memory than the Worker, which takes the channels over.
 */
export async function nativeMp3(channels: Channels, rate: number, kbps?: number, inPlace = false) {
  if (!mp3Rates(inPlace).includes(rate) || (channels[0]?.length ?? 0) > NATIVE_MP3_FRAMES)
    return null
  const { nativeMp3Call } = await import('./mp3')
  return nativeMp3Call(mp3Buffer(channels, rate, inPlace), kbps)
}

export async function encodeAudio(
  channels: Channels,
  rate: number,
  format: EncodeFormat,
  {
    bits = 16,
    float,
    kbps,
    inPlace = false,
    wasm,
    progress,
  }: {
    /** WAV and FLAC: the PCM sample depth */
    bits?: 16 | 24
    /** WAV: 32-bit IEEE float instead, every sample as it is (One save rule) */
    float?: 32
    /** MP3: the constant bitrate, kbit/s (the encoder's default 192) */
    kbps?: number
    /** MP3: written back into its own file, so it keeps a mono sound mono and any MPEG rate */
    inPlace?: boolean
    /**
     * MP3 and M4A: the encoder's bytes where it cannot be fetched (the CLI reads its file:
     * `rusty_mp3.wasm` or `fdk_aac.wasm`)
     */
    wasm?: BufferSource
    /** hears the share encoded where the encoder counts it (FLAC, M4A) */
    progress?: (share: number) => void
  } = {},
): Promise<Uint8Array> {
  if (format === 'wav')
    return float
      ? (await import('../project-media')).writeFloatWav(channels, rate)
      : writeWav(channels, rate, bits)
  if (format === 'flac') {
    // every FLAC export carries a comment block and PADDING, so Info can later be written
    // in place (docs/format/gladaudio.md, The project's tags)
    const [{ encodeFlacFile }, { withTags }] = await Promise.all([
      import('../flac'),
      import('../tags'),
    ])
    return withTags(encodeFlacFile(channels, rate, bits, progress), undefined)
  }
  if (format === 'm4a') {
    // AAC-LC at 192 kbit/s, mono or stereo at 44.1 or 48 kHz (others resampled to 48 kHz)
    const { AAC_MAX_CHANNELS, AAC_RATES } = await import('./aac-choice')
    const to = AAC_RATES.includes(rate) ? rate : 48000
    const count = Math.min(Math.max(1, channels.length), AAC_MAX_CHANNELS)
    const pcm = resample(remap(channels, count), rate, to)
    return (await import('./m4a')).encodeM4aPcm(pcm, to, {
      ...(wasm ? { wasm } : {}),
      ...(progress ? { progress } : {}),
    })
  }
  const { encodeMp3 } = await import('./mp3')
  return encodeMp3(mp3Buffer(channels, rate, inPlace), wasm, kbps)
}
