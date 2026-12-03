// SPDX-License-Identifier: Apache-2.0
/**
 * Which imported files a project keeps as they are (docs/format/gladaudio.md, Media): a
 * sound the project reader reads back the same, never a video. Anything else (a µ-law or
 * ADPCM WAV, a FLAC whose header gives no length, the sound of a video) is written as a
 * render source. DOM-free; loaded with the project code, not in the editor's first open.
 */
import { readFlac, streamInfo } from './flac-decode'
import type { Channels } from './model'
import { headerFrames, keepsNoPictures, mediaExtOf } from './project-media'
import { keepSourceMedia, type SourceMedia } from './source-media'

/**
 * Whether a project may keep `bytes` for a sound its decoder gave `frames` frames of: a format
 * of the media table, not a video (a Matroska or WebM file only when its Tracks prove it
 * audio-only), and a WAV or FLAC that audio-core's own reader decodes to those frames (the
 * reader decodes them itself when the project opens): a WAV's header says so; a FLAC is
 * decoded once more.
 */
export function keepableSource(bytes: Uint8Array, frames: number): boolean {
  const ext = mediaExtOf(bytes)
  if (!ext || !keepsNoPictures(bytes)) return false
  if (ext !== 'wav' && ext !== 'flac') return true
  try {
    // a WAV by its header, which is all readWav needs to read the same frames
    if (ext === 'wav') {
      const header = headerFrames(bytes)!
      return !!header.readable && header.frames === frames
    }
    if (streamInfo(bytes).total !== frames) return false
    return (readFlac(bytes).channels[0]?.length ?? 0) === frames
  } catch {
    return false
  }
}

/**
 * Note `media` as the file behind `channels` when a project may keep it (`keepableSource`);
 * else nothing is kept, and a save writes a render source. Returns the channels.
 */
export function keepImported(channels: Channels, media: SourceMedia): Channels {
  return keepableSource(media.bytes, media.frames) ? keepSourceMedia(channels, media) : channels
}
