// SPDX-License-Identifier: Apache-2.0
/**
 * The `.gladaudio` format's tables (docs/format/gladaudio.md): its version, media type, the
 * fields of each strict level in the order GladOffice writes them, the names of its growing
 * lists and its limits. No imports, so the web build's site metadata reads it as it is (the
 * JSON Schema, `project-schema.ts`).
 */

export const GLADAUDIO_SCHEMA = 1
/** minor 1: `meta` holds the common metadata (docs/format/gladaudio.md, The project's tags) */
export const GLADAUDIO_MINOR = 1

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
/**
 * `meta`'s fields in the order GladOffice writes them: the common metadata's
 * (`METADATA_FIELDS`, @gladoffice/gladformat/metadata; a test keeps them equal), then a sound's
 * own `album` and `date`
 */
export const META_FIELDS = [
  'title',
  'description',
  'keywords',
  'authors',
  'license',
  'licenseText',
  'source',
  'language',
  'album',
  'date',
] as const
/** minor 0's fields, read with their meaning and never written: `artist` and `comment` */
export const OLDER_META_FIELDS = ['artist', 'comment'] as const
/** the fields minor 0 had and still writes; any other field of `meta` makes a file minor 1 */
export const MINOR0_META_FIELDS = ['title', 'album', 'date'] as const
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
  // the package's sizes (entries, bytes) are one table for every reader, audio-core's, the
  // platform's, the CLI's and the desktop app's: AUDIO_PACKAGE_LIMITS, @gladoffice/platform/audio-package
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
