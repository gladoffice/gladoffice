// SPDX-License-Identifier: Apache-2.0
/**
 * The `.gladsound` format's tables (docs/format/gladsound.md): its version, media type, the
 * fields of each level in the order they are written, and its limits. No imports, so the web
 * build's site metadata reads the JSON Schema made from them (`sound-schema.ts`) as it is.
 */

export const GLADSOUND_SCHEMA = 1
export const GLADSOUND_MINOR = 0
export const GLADSOUND_MIME = 'application/vnd.gladoffice.sound+json'

export const SOUND_FIELDS = [
  'format',
  'schema',
  'minor',
  'meta',
  'seconds',
  'loop',
  'seed',
  'layers',
  'extensions',
] as const
export const LAYER_FIELDS = ['recipe', 'at', 'gainDb', 'params', 'repeat'] as const
export const REPEAT_FIELDS = ['count', 'every', 'jitter', 'stepDb', 'varyDb', 'varyCents'] as const

/** ranges as [least, most]; `rendered`: seconds of sound all hits together may take to make */
export const SOUND_LIMITS = {
  layers: 32,
  seconds: [0.005, 30],
  seed: [0, 4_294_967_295],
  at: [0, 30],
  gainDb: [-60, 12],
  count: [1, 200],
  every: [0.001, 30],
  jitter: [0, 1],
  stepDb: [-24, 24],
  varyDb: [0, 24],
  varyCents: [0, 2400],
  rendered: 300,
} as const
