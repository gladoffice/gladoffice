// SPDX-License-Identifier: Apache-2.0
/** Compressed audio export: MP3 and Ogg Opus (docs/spec/music.md, Interchange › Audio). */
import type { StereoBuffer } from '@gladoffice/music-core'

export type AudioFormat = 'mp3' | 'ogg'

/** The compressed formats this browser can export. */
export async function audioExportFormats(): Promise<AudioFormat[]> {
  return []
}

/** A rendered score encoded as MP3 or Ogg Opus. */
export async function encodeAudio(_buffer: StereoBuffer, format: AudioFormat): Promise<Uint8Array> {
  throw new Error(`${format} export is not implemented yet`)
}
