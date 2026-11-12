// SPDX-License-Identifier: Apache-2.0
/** Compressed audio export, isolated from playback in a short-lived module Worker. */
import type { StereoBuffer } from '@gladoffice/music-core'
import { supportsAac } from './aac-encode'

export type AudioFormat = 'mp3' | 'ogg' | 'm4a' | 'flac'

/** The pinned WASM wrapper flushes audio and writes exact gapless trimming. */
export const MP3_EXPORT_ENABLED = true

/**
 * whether this browser encodes Ogg Opus: the shared encoder's settings, probed here so that
 * opening the editor never downloads the encoder itself (docs/spec/quality.md, Budgets)
 */
async function supportsOpus(): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return false
  try {
    return !!(
      await AudioEncoder.isConfigSupported({
        codec: 'opus',
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: 160000,
        opus: { format: 'ogg', frameDuration: 20000 },
      })
    ).supported
  } catch {
    return false
  }
}

export async function audioExportFormats(): Promise<AudioFormat[]> {
  if (typeof Worker === 'undefined') return []
  const formats: AudioFormat[] =
    MP3_EXPORT_ENABLED && typeof WebAssembly !== 'undefined' ? ['mp3'] : []
  if (await supportsOpus()) formats.push('ogg')
  // AAC through the browser's encoder; hidden where there is none (Firefox)
  if (await supportsAac()) formats.push('m4a')
  // our own FLAC encoder needs only the Worker
  formats.push('flac')
  return formats
}

export async function encodeAudio(buffer: StereoBuffer, format: AudioFormat): Promise<Uint8Array> {
  if (typeof Worker === 'undefined')
    throw new Error('This browser cannot run the audio encoder. Choose WAV export instead.')
  const worker = new Worker(new URL('./audio-worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<Uint8Array>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<{ bytes?: Uint8Array; error?: string }>) => {
        if (event.data.error) reject(new Error(event.data.error))
        else resolve(event.data.bytes!)
      }
      worker.onerror = (event) =>
        reject(new Error(event.message || 'The audio encoder failed. Choose WAV instead.'))
      worker.onmessageerror = () =>
        reject(new Error('Could not read the encoded audio. Choose WAV instead.'))
      worker.postMessage({ buffer, format })
    })
  } finally {
    worker.terminate()
  }
}
