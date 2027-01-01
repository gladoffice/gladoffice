// SPDX-License-Identifier: Apache-2.0
/**
 * The JSON Schema (2020-12) of the `.gladmusic` envelope (docs/format/gladmusic.md;
 * format-ops.md, File format › Versions), published at gladoffice.com/schema/gladmusic.json
 * and gladmusic-2.2.json. It checks the structure, keys, types and ranges; the bar, event
 * and pattern strings are checked by the grammar and the strict gate (`readMusicFile`).
 */
import { MAX_BARS, MAX_FORM, MAX_SECTIONS, MAX_TRACKS } from './file'
import { BAR_KEY } from './file-text'
import { FILE_SCHEMA, VOICE_MINOR } from './file-version'
import { TITLE_MAX } from './file-meta'
import { METADATA_JSON_SCHEMA } from '@gladoffice/gladformat/metadata'
import {
  LYRIC_LANG,
  LYRIC_VERSION_ID,
  MAX_LYRIC_VERSION_NAME,
  MAX_LYRIC_VERSIONS,
} from './lyric-versions'
import { PRESET_NAMES, TRACK_CLEFS } from './model'
import { MAX_CAPO, MAX_STRINGS, MIN_STRINGS } from './tab'
import { MAX_TRANSPOSE } from './written-key'
import { MAX_REFERENCE_OFFSET_MS, MAX_REFERENCE_VOLUME, REFERENCE_HASH } from './reference'
import { CATALOG_NAME } from '@gladoffice/platform/catalog-name'

const object = (
  properties: Record<string, unknown>,
  required: string[] = Object.keys(properties),
): Record<string, unknown> => ({
  type: 'object',
  required,
  additionalProperties: false,
  properties,
})
const number = { type: 'number' }
const text = (maxLength: number) => ({ type: 'string', maxLength })
const id = { type: 'string', pattern: '^[A-Za-z0-9_-]{1,40}$' }
const extensions = {
  type: 'object',
  description: "another program's data, kept verbatim and never interpreted",
}
const license = { enum: ['CC0', 'public-domain'] }

/** The schema, with `id` as its `$id` (the address it is published at). */
export function gladmusicSchema(id_?: string): Record<string, unknown> {
  // the record of a transcribed piece (docs/format/gladmusic.md, The song's metadata)
  const transcription = object(
    {
      edition: text(400),
      deviations: {
        type: 'array',
        items: object(
          {
            kind: { enum: ['dropped', 'approximated', 'kept', 'repaired', 'differs', 'corrected'] },
            part: text(200),
            measure: { type: 'integer', minimum: 0 },
            what: text(400),
            explained: text(1000),
          },
          ['kind', 'what'],
        ),
      },
      others: {
        type: 'array',
        maxItems: 16,
        items: object({ url: text(2000), edition: text(400), license }, ['url', 'license']),
      },
      record: text(2000),
    },
    ['deviations'],
  )
  // the song's metadata: the common metadata, title required, and the transcription record
  const meta = object(
    { ...METADATA_JSON_SCHEMA.properties, title: text(TITLE_MAX), transcription },
    ['title'],
  )
  const track = object(
    {
      id: { ...id, not: { const: BAR_KEY } },
      name: text(80),
      kind: { enum: ['notes', 'auto'] },
      role: { enum: ['pad', 'arp', 'bass', 'drums'] },
      pattern: { type: 'string', description: 'a pattern string (docs/format/gladmusic.md)' },
      instrument: {
        ...object(
          {
            // a preset this version does not know is kept (docs/format/README.md)
            preset: { type: 'string', pattern: CATALOG_NAME.source, examples: [...PRESET_NAMES] },
            params: { type: 'object', additionalProperties: number },
            // a kept sound (2.1): both or neither; the voice's rules are the gate's
            engine: { type: 'integer', minimum: 1, maximum: 1000 },
            voice: {
              type: 'object',
              description:
                "the track's sound as data: params, pitches, seconds and nodes (docs/format/gladmusic.md, Kept instrument sounds)",
            },
          },
          ['preset', 'params'],
        ),
        dependentRequired: { engine: ['voice'], voice: ['engine'] },
      },
      mix: object({
        gainDb: number,
        pan: number,
        reverbSend: number,
        mute: { type: 'boolean' },
        solo: { type: 'boolean' },
      }),
      clef: { enum: [...TRACK_CLEFS] },
      transpose: {
        type: 'integer',
        minimum: -MAX_TRANSPOSE,
        maximum: MAX_TRANSPOSE,
        not: { const: 0 },
      },
      tab: object(
        {
          strings: {
            type: 'array',
            items: { type: 'integer', minimum: 0, maximum: 127 },
            minItems: MIN_STRINGS,
            maxItems: MAX_STRINGS,
          },
          capo: { type: 'integer', minimum: 1, maximum: MAX_CAPO },
        },
        ['strings'],
      ),
      part: { type: 'string', minLength: 1, maxLength: 64 },
      extensions,
    },
    ['id', 'name', 'kind', 'instrument', 'mix'],
  )
  const section = object(
    {
      id,
      name: text(80),
      patterns: { type: 'object', additionalProperties: { type: 'string' } },
      mix: {
        type: 'object',
        additionalProperties: object(
          {
            gainDb: { type: 'number', minimum: -24, maximum: 12 },
            mute: { const: true },
            cutTails: { const: true },
          },
          [],
        ),
      },
      cutTails: { const: true },
      bars: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_BARS,
        items: {
          type: 'object',
          description: `a bar: per track id the track's event or pattern string, and "${BAR_KEY}", the bar string`,
          propertyNames: { pattern: '^[A-Za-z0-9_-]{1,40}$' },
          additionalProperties: { type: 'string' },
        },
      },
      extensions,
    },
    ['id', 'name', 'bars'],
  )
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    ...(id_ ? { $id: id_ } : {}),
    title: `GladOffice music score (.gladmusic, schema ${FILE_SCHEMA})`,
    description:
      "A .gladmusic file (https://gladoffice.com/agents.md): a song or score as UTF-8 JSON whose sections hold one object per bar, with each track's notes, the chord symbols and the accompaniment patterns as compact text strings. This schema checks the envelope of a file of minor version 1 or below; the strings follow the grammar of docs/format/gladmusic.md.",
    ...object(
      {
        format: { const: 'gladmusic' },
        schema: { const: FILE_SCHEMA },
        minor: { type: 'integer', minimum: 0 },
        synth: { type: 'integer', minimum: 1 },
        meta,
        global: object(
          {
            bpm: number,
            key: text(20),
            timeSig: {
              type: 'array',
              prefixItems: [{ type: 'integer', minimum: 1, maximum: 16 }, { enum: [2, 4, 8] }],
              items: false,
              minItems: 2,
            },
            fills: { const: true },
          },
          ['bpm', 'key', 'timeSig'],
        ),
        lyrics: {
          ...object({
            default: { type: 'string', pattern: LYRIC_VERSION_ID.source },
            versions: {
              type: 'object',
              minProperties: 1,
              maxProperties: MAX_LYRIC_VERSIONS,
              propertyNames: { pattern: LYRIC_VERSION_ID.source },
              additionalProperties: object(
                {
                  lang: { type: 'string', pattern: LYRIC_LANG.source },
                  name: { type: 'string', minLength: 1, maxLength: MAX_LYRIC_VERSION_NAME },
                },
                ['lang'],
              ),
            },
          }),
          description:
            'the lyric versions and the default one; every lyric mark names one (docs/format/gladmusic.md, Lyric versions)',
        },
        seed: { type: 'integer', minimum: 0, maximum: 0xffffffff },
        form: { type: 'array', minItems: 1, maxItems: MAX_FORM, items: id },
        tracks: { type: 'array', minItems: 1, maxItems: MAX_TRACKS, items: track },
        master: object(
          {
            reverb: object({ decay: number, preDelayMs: number, damping: number, wet: number }),
            driveDb: number,
            gainDb: number,
            limiter: { type: 'boolean' },
            compression: number,
          },
          ['reverb', 'driveDb', 'gainDb', 'limiter'],
        ),
        reference: {
          ...object({
            name: { type: 'string', minLength: 1, maxLength: 255 },
            hash: { type: 'string', pattern: REFERENCE_HASH.source },
            size: { type: 'integer', minimum: 0 },
            offsetMs: {
              type: 'number',
              minimum: -MAX_REFERENCE_OFFSET_MS,
              maximum: MAX_REFERENCE_OFFSET_MS,
            },
            volume: { type: 'number', minimum: 0, maximum: MAX_REFERENCE_VOLUME },
            muted: { type: 'boolean' },
          }),
          description:
            'the reference recording, described: its bytes stay on the device (docs/spec/music/reference.md)',
        },
        sections: { type: 'array', minItems: 1, maxItems: MAX_SECTIONS, items: section },
        extensions,
      },
      ['format', 'schema', 'meta', 'global', 'seed', 'form', 'tracks', 'master', 'sections'],
    ),
    // a kept instrument sound, lyrics and a reference are version 2.1: such a file says "minor": 1 or more
    if: {
      anyOf: [
        {
          properties: {
            tracks: {
              type: 'array',
              contains: {
                type: 'object',
                properties: {
                  instrument: {
                    type: 'object',
                    anyOf: [
                      { properties: { voice: true }, required: ['voice'] },
                      { properties: { engine: true }, required: ['engine'] },
                    ],
                  },
                },
              },
            },
          },
          required: ['tracks'],
        },
        { properties: { lyrics: true }, required: ['lyrics'] },
        { properties: { reference: true }, required: ['reference'] },
      ],
    },
    then: {
      required: ['minor'],
      properties: { minor: { type: 'integer', minimum: VOICE_MINOR } },
    },
  }
}
