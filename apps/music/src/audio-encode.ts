// SPDX-License-Identifier: Apache-2.0
/** Compressed audio export, isolated from playback in a short-lived module Worker. */
import type { StereoBuffer } from '@gladoffice/music-core'
import { supportsOpus } from './opus-encode'

export type AudioFormat = 'mp3' | 'ogg'

/**
 * MP3 export is hidden until an encoder passes the evaluation (docs/spec/music.md, Audio
 * export): the code stays, the menu item and the format are off.
 */
export const MP3_EXPORT_ENABLED = false

export async function audioExportFormats(): Promise<AudioFormat[]> {
  if (typeof Worker === 'undefined') return []
  const formats: AudioFormat[] =
    MP3_EXPORT_ENABLED && typeof WebAssembly !== 'undefined' ? ['mp3'] : []
  if (await supportsOpus()) formats.push('ogg')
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
