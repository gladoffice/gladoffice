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
export const SOURCE_FIELDS = [
  'file',
  'rate',
  'channels',
  'frames',
  'name',
  'origin',
  'extensions',
] as const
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
export const LABEL_FIELDS = ['id', 'at', 'end', 'text', 'extensions'] as const

/** a track's colours this version knows (a growing list: docs/format/README.md) */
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

/** a name of a growing list: a letter or digit, then up to 99 letters, digits, `.`, `_`, `:` or `-` */
export const GROWING_NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/

/** a media entry: the first 16 hex digits of the SHA-256 of its bytes and its extension */
export const MEDIA_FILE = /^media\/([0-9a-f]{16})\.(wav|flac|mp3|m4a|aac|ogg|opus|weba)$/

/**
 * a media entry of a newer minor: any extension of letters and digits (Versions and
 * extensions); a source whose extension this version does not know plays as silence
 */
export const NEWER_MEDIA_FILE = /^media\/([0-9a-f]{16})\.([a-z0-9]{1,10})$/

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
  /**
   * bytes of one entry: the whole package (a ZIP is one buffer for fflate and the browser), so
   * a 2 GiB 16-bit WAV, which decodes to the 4 GiB of `decodedBytes`, fits; ZIP32-safe
   */
  entryBytes: 2 * 1024 ** 3,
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
  /** the timeline: a clip or label ends within 24 hours at the project rate */
  timelineSeconds: 86_400,
  rate: [3_000, 768_000],
  channels: 8,
  trackVolume: 4,
  clipVolume: 16,
  duckingDb: 60,
  duckingSeconds: 10,
  trackName: 200,
  text: 1_000,
} as const
