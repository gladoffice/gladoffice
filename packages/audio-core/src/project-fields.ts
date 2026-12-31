// SPDX-License-Identifier: Apache-2.0
/**
 * The `.gladaudio` format's tables (docs/format/gladaudio.md): its version, media type, the
 * fields of each strict level in the order GladOffice writes them, the names of its growing
 * lists and its limits. No imports, so the web build's site metadata reads it as it is (the
 * JSON Schema, `project-schema.ts`).
 */

export const GLADAUDIO_SCHEMA = 1
/** 1: `tags` */
export const TAGS_MINOR = 1
/** 2: a track's `curves` */
export const CURVES_MINOR = 2
/** 3: a score among the sounds (`media/….gladmusic`) */
export const SCORE_MINOR = 3
/** 4: a sound document among them (`media/….gladsound`) */
export const GLADAUDIO_MINOR = 4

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
  'tags',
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
  'curves',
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
export const CURVE_FIELDS = ['volume', 'pan'] as const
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

/** a tag's name: what a Vorbis comment allows */
export const TAG_NAME = /^[ -<>-}]{1,100}$/
/**
 * the names no tag of `tags` has: those the tag reader fills `meta` and the labels from, in every
 * kind of file (`TAG_IDS`, tags.ts; a test holds them equal), pictures, and the sound's own layout
 */
export const OWN_TAG = new RegExp(
  `^(?:${[
    'TITLE|ARTIST|COMPOSER|LYRICIST|DESCRIPTION|LICENSE|ALBUM|DATE|LANGUAGE|CHAPTER\\d.*',
    'TIT2|TPE1|TCOM|TEXT|COMM|TCOP|TALB|TDRC|TYER|TDAT|TIME',
    'INAM|IART|ICMT|IKEY|ICOP|IPRD|ICRD',
    'METADATA_BLOCK_PICTURE|COVERART|WAVEFORMATEXTENSIBLE_CHANNEL_MASK',
  ].join('|')})$`,
  'i',
)

/** a media entry: the first 16 hex digits of the SHA-256 of its bytes and its extension */
export const MEDIA_FILE =
  /^media\/([0-9a-f]{16})\.(wav|flac|mp3|m4a|aac|ogg|opus|weba|gladmusic|gladsound)$/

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
  gladmusic: 'application/vnd.gladoffice.music+json',
  gladsound: 'application/vnd.gladoffice.sound+json',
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
  /** points of one curve */
  curvePoints: 10_000,
  /** their values (`VOLUME_CURVE`, `PAN_CURVE`, @gladoffice/gladformat/curve; a test holds them equal) */
  volumeCurve: [-60, 12],
  panCurve: [-1, 1],
  trackName: 200,
  text: 1_000,
  /** the tags beside `meta`, and the UTF-16 units of one */
  tags: 500,
  tagText: 65_536,
} as const

/** A name or label within its limit, counted in code points as the reader counts it. */
export const firstChars = (text: string, most: number): string =>
  text.length > most ? [...text].slice(0, most).join('') : text
