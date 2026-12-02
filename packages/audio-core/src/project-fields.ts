// SPDX-License-Identifier: Apache-2.0
/**
 * The `.gladaudio` format's tables (docs/format/gladaudio.md): its version, media type, the
 * fields of each strict level in the order GladOffice writes them, the names of its growing
 * lists and its limits. No imports, so the web build's site metadata reads it as it is (the
 * JSON Schema, `project-schema.ts`).
 */

export const GLADAUDIO_SCHEMA = 1
export const GLADAUDIO_MINOR = 0

/** each strict level's fields, in the order of the format's tables (Layout) */
export const PROJECT_FIELDS = [
  'format',
  'schema',
  'minor',
  'sampleRate',
  'channels',
  'bits',
  'name',
  'meta',
  'sources',
  'tracks',
  'labels',
  'extensions',
] as const
export const META_FIELDS = ['title', 'artist', 'album', 'date', 'comment'] as const
export const SOURCE_FIELDS = ['file', 'rate', 'channels', 'frames', 'name', 'origin'] as const
export const TRACK_FIELDS = [
  'id',
  'name',
  'volume',
  'pan',
  'mute',
  'solo',
  'ducking',
  'colour',
  'clips',
  'extensions',
] as const
export const CLIP_FIELDS = [
  'id',
  'at',
  'length',
  'src',
  'in',
  'volume',
  'fadeIn',
  'fadeOut',
  'extensions',
] as const
export const FADE_FIELDS = ['length', 'curve'] as const
export const DUCKING_FIELDS = ['amount', 'attack', 'release'] as const
export const LABEL_FIELDS = ['id', 'at', 'end', 'text'] as const

/** the growing lists (docs/format/README.md, Names from a growing list): what this version knows */
export const ORIGINS = ['import', 'recording', 'render'] as const
export const COLOURS = [
  'teal',
  'blue',
  'violet',
  'pink',
  'red',
  'orange',
  'yellow',
  'green',
  'grey',
] as const
export const CURVES = ['linear', 'equalPower', 's'] as const

/** a name of a growing list: a letter or digit, then up to 99 letters, digits, `.`, `_`, `:` or `-` */
export const GROWING_NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/

/** a media entry: the first 16 hex digits of the SHA-256 of its bytes and its extension */
export const MEDIA_FILE = /^media\/([0-9a-f]{16})\.(wav|flac|mp3|m4a|aac|ogg|opus|weba)$/

/** the media type of each extension (Media) */
export const MEDIA_TYPES = {
  wav: 'audio/wav',
  flac: 'audio/flac',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/opus',
  weba: 'audio/webm',
} as const
export type MediaExt = keyof typeof MEDIA_TYPES

/** the limits (Limits, Security) */
export const LIMITS = {
  entries: 20_000,
  entryBytes: 1024 ** 3,
  totalBytes: 2 * 1024 ** 3,
  jsonBytes: 64 * 1024 ** 2,
  depth: 32,
  tracks: 64,
  clips: 10_000,
  labels: 10_000,
  sources: 1_000,
  /** decoded samples of all sources together, bytes of 32-bit floats */
  decodedBytes: 4 * 1024 ** 3,
  /** frames of one source */
  frames: 2 ** 31 - 1,
  rate: [3_000, 768_000],
  channels: 8,
  trackVolume: 4,
  clipVolume: 16,
  duckingDb: 60,
  duckingSeconds: 10,
  trackName: 200,
  text: 1_000,
} as const
