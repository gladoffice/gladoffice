// SPDX-License-Identifier: Apache-2.0
// The JSON Schema of a .gladaudio's project.json (docs/format/gladaudio.md, project.json), made
// from the tables of `project-fields.ts`. It describes the fields of this reader's minor: a file
// of a newer minor may have more and still open (read-only). What it cannot say (a clip's `in`
// within its source, unique ids, sources that match their bytes) the reader checks.
import {
  CLIP_FIELDS,
  CURVE_FIELDS,
  DUCKING_FIELDS,
  FADE_FIELDS,
  GLADAUDIO_MINOR,
  GLADAUDIO_SCHEMA,
  GROWING_NAME,
  LABEL_FIELDS,
  LIMITS,
  MEDIA_FILE,
  META_FIELDS,
  OWN_TAG,
  PROJECT_FIELDS,
  SOURCE_FIELDS,
  TAG_NAME,
  TRACK_FIELDS,
} from './project-fields'

const FRAMES = { type: 'integer', minimum: 0 }
const ID = { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' }
const NAME = { type: 'string', pattern: GROWING_NAME.source }
const text = (max: number) => ({ type: 'string', maxLength: max })
const range = (minimum: number, maximum: number) => ({ type: 'number', minimum, maximum })
const object = (
  fields: readonly string[],
  properties: Record<string, object>,
  required: string[],
) => {
  if (Object.keys(properties).join() !== fields.join()) throw new Error('schema and fields differ')
  return { type: 'object', required, additionalProperties: false, properties }
}

const FADE = object(FADE_FIELDS, { length: { type: 'integer', minimum: 1 }, curve: NAME }, [
  'length',
])

/**
 * The schema; `id` is the address it is published at, `metadata` the common metadata's schema
 * (`METADATA_JSON_SCHEMA`, @gladoffice/gladformat/metadata), passed in so that this module
 * imports no package and the web build's site metadata loads it in Node.
 */
export function gladaudioSchema(
  id: string,
  metadata: { properties: Record<string, object> },
): Record<string, unknown> {
  const meta = object(
    META_FIELDS,
    { ...metadata.properties, album: text(LIMITS.text), date: text(LIMITS.text) },
    [],
  )
  const source = object(
    SOURCE_FIELDS,
    {
      file: { type: 'string', pattern: MEDIA_FILE.source },
      rate: { type: 'integer', minimum: LIMITS.rate[0], maximum: LIMITS.rate[1] },
      channels: { type: 'integer', minimum: 1, maximum: LIMITS.channels },
      frames: { type: 'integer', minimum: 0, maximum: LIMITS.frames },
      name: text(LIMITS.text),
      origin: NAME,
      extensions: { type: 'object' },
    },
    ['file', 'rate', 'channels', 'frames'],
  )
  const clip = object(
    CLIP_FIELDS,
    {
      id: ID,
      at: FRAMES,
      length: { type: 'integer', minimum: 1 },
      src: { type: 'string', pattern: MEDIA_FILE.source },
      in: FRAMES,
      volume: range(0, LIMITS.clipVolume),
      fadeIn: { $ref: '#/$defs/fade' },
      fadeOut: { $ref: '#/$defs/fade' },
      extensions: { type: 'object' },
    },
    ['id', 'at', 'length'],
  )
  // a clip that plays a source says where in it; a silent clip has no `in`
  const playing = { ...clip, dependentRequired: { src: ['in'], in: ['src'] } }
  const ducking = object(
    DUCKING_FIELDS,
    {
      amount: range(0, LIMITS.duckingDb),
      attack: range(0, LIMITS.duckingSeconds),
      release: range(0, LIMITS.duckingSeconds),
    },
    ['amount', 'attack', 'release'],
  )
  const curve = ([min, max]: readonly [number, number]) => ({
    type: 'array',
    minItems: 1,
    maxItems: LIMITS.curvePoints,
    items: {
      type: 'array',
      prefixItems: [FRAMES, range(min, max)],
      items: false,
      minItems: 2,
    },
  })
  const curves = object(
    CURVE_FIELDS,
    { volume: curve(LIMITS.volumeCurve), pan: curve(LIMITS.panCurve) },
    [],
  )
  const track = object(
    TRACK_FIELDS,
    {
      id: ID,
      name: text(LIMITS.trackName),
      volume: range(0, LIMITS.trackVolume),
      pan: range(-1, 1),
      mute: { type: 'boolean' },
      solo: { type: 'boolean' },
      ducking,
      curves,
      colour: NAME,
      clips: { type: 'array', maxItems: LIMITS.clips, items: { $ref: '#/$defs/clip' } },
      extensions: { type: 'object' },
    },
    ['id', 'name', 'clips'],
  )
  const label = object(
    LABEL_FIELDS,
    { id: ID, at: FRAMES, end: FRAMES, text: text(LIMITS.text), extensions: { type: 'object' } },
    ['id', 'at', 'text'],
  )
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: id,
    title: `GladOffice .gladaudio project.json, schema ${GLADAUDIO_SCHEMA}`,
    description:
      `The project of a .gladaudio (docs/format/gladaudio.md) of schema ${GLADAUDIO_SCHEMA}, minor ${GLADAUDIO_MINOR}. ` +
      'A file of a newer minor may have more fields and still opens, read-only.',
    ...object(
      PROJECT_FIELDS,
      {
        format: { const: 'gladaudio' },
        schema: { const: GLADAUDIO_SCHEMA },
        minor: { type: 'integer', minimum: 0 },
        sampleRate: { type: 'integer', minimum: LIMITS.rate[0], maximum: LIMITS.rate[1] },
        channels: { type: 'integer', minimum: 1, maximum: LIMITS.channels },
        bits: { enum: [16, 24] },
        name: text(LIMITS.text),
        meta,
        tags: {
          type: 'object',
          maxProperties: LIMITS.tags,
          // the reader refuses them in lower case too, which a pattern has no flag for
          propertyNames: { pattern: TAG_NAME.source, not: { pattern: OWN_TAG.source } },
          additionalProperties: text(LIMITS.tagText),
        },
        sources: { type: 'array', maxItems: LIMITS.sources, items: source },
        tracks: { type: 'array', maxItems: LIMITS.tracks, items: track },
        labels: { type: 'array', maxItems: LIMITS.labels, items: label },
        extensions: { type: 'object' },
      },
      ['format', 'schema', 'sampleRate', 'channels', 'sources', 'tracks'],
    ),
    $defs: { fade: FADE, clip: playing },
  }
}
