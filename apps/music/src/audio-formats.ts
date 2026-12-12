// SPDX-License-Identifier: Apache-2.0
// The formats File › Export offers, known at the first open; the encoder itself
// (audio-encode.ts) loads when an export starts (kindBuild music, onUseAfterOpen).
import { writesM4a } from './aac-encode'

export type AudioFormat = 'mp3' | 'ogg' | 'm4a' | 'flac'

/** The pinned WASM wrapper flushes audio and writes exact gapless trimming. */
export const MP3_EXPORT_ENABLED = true

export async function audioExportFormats(): Promise<AudioFormat[]> {
  if (typeof Worker === 'undefined') return []
  const formats: AudioFormat[] =
    MP3_EXPORT_ENABLED && typeof WebAssembly !== 'undefined' ? ['mp3'] : []
  // the encoder's own check, loaded with the probe: never in the first open. Offline the
  // probe may be out of reach (it is not in the editor's preload): no Ogg then, and the
  // editor still opens (docs/spec/quality.md, Data safety)
  const supportsOpus = await import('@gladoffice/audio-core/encoders/opus-config').then(
    (module) => module.supportsOpus,
    () => async () => false,
  )
  if (await supportsOpus()) formats.push('ogg')
  // AAC through the browser's encoder, else the bundled one (Firefox, Chromium on Linux)
  if (await writesM4a()) formats.push('m4a')
  // our own FLAC encoder needs only the Worker
  formats.push('flac')
  return formats
}
