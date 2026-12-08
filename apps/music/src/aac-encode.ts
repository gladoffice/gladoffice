// SPDX-License-Identifier: Apache-2.0
/**
 * M4A export: AAC-LC from the browser's WebCodecs encoder, else from the bundled one
 * (`@gladoffice/audio-core/encoders/aac-fallback`), in an MP4 container written by
 * Mediabunny, the library the video export uses (docs/spec/music/interchange.md, M4A).
 */
import type { StereoBuffer } from '@gladoffice/music-core'
import { resampleStereo } from '@gladoffice/audio-core/encoders/resample-stereo'
import { unstampMp4 } from '@gladoffice/audio-core/encoders/mp4-times'

/**
 * the bitrate the bundled encoder is registered at (`AAC_BITRATE` of
 * `@gladoffice/audio-core/encoders/aac-choice`, not imported so that module stays out of
 * Music's first open; `audio-m4a-fallback.test.ts` writes through the encoder registered at
 * that bitrate, so it fails if the two differ)
 */
const AAC_BITRATE = 192000

/** AAC takes the synthesizer's rate when it is one of these; others resample to 48 kHz */
const AAC_RATES = [44100, 48000]

const aacRate = (sampleRate: number) => (AAC_RATES.includes(sampleRate) ? sampleRate : 48000)

function aacConfig(sampleRate: number) {
  return {
    codec: 'mp4a.40.2',
    sampleRate: aacRate(sampleRate),
    numberOfChannels: 2,
    bitrate: AAC_BITRATE,
  } as const
}

/** whether this browser encodes AAC (Firefox does not); checked at the synthesizer's rate */
export async function supportsAac(sampleRate = 44100): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined') return false
  try {
    return !!(await AudioEncoder.isConfigSupported(aacConfig(sampleRate))).supported
  } catch {
    return false
  }
}

/**
 * whether M4A can be written here: by the browser's encoder, else by the bundled one, which
 * needs only WebAssembly (as the MP3 encoder does)
 */
export async function writesM4a(sampleRate = 44100): Promise<boolean> {
  return typeof WebAssembly !== 'undefined' || (await supportsAac(sampleRate))
}

/** `progress` hears the share encoded as the frames go in */
export async function encodeM4a(
  buffer: StereoBuffer,
  progress?: (share: number) => void,
): Promise<Uint8Array> {
  // the browser's encoder, else the bundled one, registered with Mediabunny for what the
  // browser refuses (none without WebAssembly, or offline before it was ever loaded)
  if (
    !(await supportsAac(buffer.sampleRate)) &&
    (typeof WebAssembly === 'undefined' ||
      !(await (await import('@gladoffice/audio-core/encoders/aac-fallback')).registerAacFallback()))
  )
    throw new Error('This browser cannot encode M4A. Choose MP3 or WAV instead.')
  const pcm = resampleStereo(buffer, aacRate(buffer.sampleRate))
  if (!pcm.left.length) throw new Error('There is no audio to export. Add notes and try again.')
  const { AudioSample, AudioSampleSource, BufferTarget, Mp4OutputFormat, Output, Quality } =
    await import('mediabunny')
  const target = new BufferTarget()
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target })
  const source = new AudioSampleSource({
    codec: 'aac',
    quality: new Quality({ bitrate: AAC_BITRATE }),
  })
  output.addAudioTrack(source)
  await output.start()
  const frames = 1024
  for (let offset = 0; offset < pcm.left.length; offset += frames) {
    const n = Math.min(frames, pcm.left.length - offset)
    const data = new Float32Array(n * 2)
    data.set(pcm.left.subarray(offset, offset + n))
    data.set(pcm.right.subarray(offset, offset + n), n)
    const sample = new AudioSample({
      data,
      format: 'f32-planar',
      numberOfChannels: 2,
      sampleRate: pcm.sampleRate,
      timestamp: offset / pcm.sampleRate,
    })
    try {
      await source.add(sample)
    } finally {
      sample.close()
    }
    progress?.((offset + n) / pcm.left.length)
  }
  await output.finalize()
  if (!target.buffer) throw new Error('The M4A writer returned no file. Choose WAV instead.')
  // no export time in the file (docs/spec/video.md, 4, No export time in the MP4)
  return unstampMp4(new Uint8Array(target.buffer))
}
