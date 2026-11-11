// SPDX-License-Identifier: Apache-2.0
/**
 * What the Audio editor saves (docs/spec/audio.md, Formats): WAV and FLAC with our own
 * writers, MP3 and Ogg Opus with the encoders the music editor shares
 * (`@gladoffice/audio-core/encoders/*`), M4A with our own MP4 writer; M4A and Ogg only
 * where the browser's WebCodecs encoder makes them. Every encoder loads on its Save As.
 */
import type { SaveFormat } from '@gladoffice/platform'
import type { Channels } from '@gladoffice/audio-core'

export type FormatId = 'wav' | 'wav24' | 'flac' | 'mp3' | 'm4a' | 'ogg'

export const FORMATS: (SaveFormat & { id: FormatId })[] = [
  { id: 'wav', extensions: ['wav'], mimeType: 'audio/wav' },
  { id: 'wav24', extensions: ['wav'], mimeType: 'audio/wav' },
  { id: 'flac', extensions: ['flac'], mimeType: 'audio/flac' },
  { id: 'mp3', extensions: ['mp3'], mimeType: 'audio/mpeg', notice: 'lossy' },
  { id: 'm4a', extensions: ['m4a'], mimeType: 'audio/mp4', notice: 'lossy' },
  { id: 'ogg', extensions: ['ogg', 'opus'], mimeType: 'audio/ogg', notice: 'lossy' },
]

/** what the files pickers offer */
export const ACCEPT = '.mp3,.wav,.m4a,.aac,.flac,.ogg,.opus,.mp4,.webm,audio/*'

/** the AAC encoder takes these rates; others are resampled to 48 kHz */
export const aacRate = (rate: number) => (rate === 44100 || rate === 48000 ? rate : 48000)

export const AAC_BITRATE = 192000
export const OPUS_BITRATE = 160000

export function aacConfig(rate: number, channels: number): AudioEncoderConfig {
  return {
    codec: 'mp4a.40.2',
    sampleRate: aacRate(rate),
    numberOfChannels: Math.min(2, channels),
    bitrate: AAC_BITRATE,
  }
}

export function opusConfig(channels: number): AudioEncoderConfig {
  return {
    codec: 'opus',
    sampleRate: 48000,
    numberOfChannels: Math.min(2, channels),
    bitrate: OPUS_BITRATE,
  }
}

async function encodes(config: AudioEncoderConfig): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return false
  try {
    return !!(await AudioEncoder.isConfigSupported(config)).supported
  } catch {
    return false
  }
}

/** the formats this browser writes for a document of this rate and channel count */
export async function availableFormats(rate: number, channels: number): Promise<SaveFormat[]> {
  const [aac, opus] = await Promise.all([
    encodes(aacConfig(rate, channels)),
    encodes(opusConfig(channels)),
  ])
  return FORMATS.filter(
    (f) =>
      (f.id !== 'mp3' || typeof WebAssembly !== 'undefined') &&
      (f.id !== 'm4a' || aac) &&
      (f.id !== 'ogg' || opus),
  )
}

/** the format a file name saves in, when this browser writes it */
export function formatOf(
  name: string,
  formats: readonly SaveFormat[],
  bits: 16 | 24,
): FormatId | undefined {
  const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase()
  if (ext === 'wav') return bits === 24 ? 'wav24' : 'wav'
  return formats.find((f) => ext && f.extensions.includes(ext))?.id as FormatId | undefined
}

/** the file's bytes in a format; CPU-bound ones in a Worker where there is one */
export async function encode(
  id: FormatId,
  channels: Channels,
  rate: number,
  bits: 16 | 24,
): Promise<Uint8Array> {
  if (id === 'm4a') return (await import('./encode/m4a')).encodeM4a(channels, rate)
  if (id === 'ogg') {
    const { stereo } = await import('./encode/stereo')
    const { encodeOpus } = await import('@gladoffice/audio-core/encoders/opus')
    return encodeOpus(stereo(channels, rate, [48000]))
  }
  if (typeof Worker === 'undefined')
    return (await import('./encode/pcm')).encodePcm(id, channels, rate, bits)
  const worker = new Worker(new URL('./encode/worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<Uint8Array>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<{ bytes?: Uint8Array; error?: string }>) =>
        event.data.bytes ? resolve(event.data.bytes) : reject(new Error(event.data.error))
      worker.onerror = (event) => reject(new Error(event.message))
      worker.postMessage({ id, channels, rate, bits })
    })
  } finally {
    worker.terminate()
  }
}
