// SPDX-License-Identifier: Apache-2.0
/**
 * What the music editor saves and exports (docs/spec/music.md, Interchange), as data: the
 * mount offers them, the conversion table lists them (docs/spec/conversions.md, 10.1).
 */
import { MUSIC_EXTENSION, MUSIC_MIME } from '@gladoffice/music-core'
import type { SaveFormat } from '@gladoffice/platform'

export const SCORE_IMPORT_EXTENSIONS = 'musicxml xml mxl mscz mscx mid midi abc'.split(' ')
export const SAVE_FORMATS: SaveFormat[] = [
  { id: MUSIC_EXTENSION, extensions: [MUSIC_EXTENSION], mimeType: MUSIC_MIME },
]
export const EXPORT_FORMATS: SaveFormat[] = [
  { id: 'musicxml', extensions: ['musicxml'], mimeType: 'application/vnd.recordare.musicxml+xml' },
  { id: 'mid', extensions: ['mid'], mimeType: 'audio/midi' },
  { id: 'midi', extensions: ['midi'], mimeType: 'audio/midi' },
  { id: 'abc', extensions: ['abc'], mimeType: 'text/vnd.abc' },
  { id: 'wav', extensions: ['wav'], mimeType: 'audio/wav' },
  { id: 'mp3', extensions: ['mp3'], mimeType: 'audio/mpeg' },
  { id: 'ogg', extensions: ['ogg'], mimeType: 'audio/ogg' },
  { id: 'm4a', extensions: ['m4a'], mimeType: 'audio/mp4' },
  { id: 'flac', extensions: ['flac'], mimeType: 'audio/flac' },
  { id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' },
  { id: 'svg', extensions: ['svg'], mimeType: 'image/svg+xml' },
  // a score of more than one page comes as a zip of one PNG a page (interchange.md, Image)
  { id: 'png', extensions: ['png', 'zip'], mimeType: 'image/png' },
]
/** what a reference recording may be: any audio the browser decodes (music/reference.md) */
export const REFERENCE_ACCEPT = 'audio/*,.wav,.mp3,.m4a,.aac,.ogg,.oga,.opus,.flac,.webm'
/** the compressed sound exports, each offered where this browser encodes it (audio-encode.ts) */
export const AUDIO_EXPORTS = new Set(['mp3', 'ogg', 'm4a', 'flac'])
