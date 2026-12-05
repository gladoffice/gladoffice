// SPDX-License-Identifier: Apache-2.0
// The JSON Schema of a .gladdoc's document.json (docs/format/gladdoc.md, document.json), made
// from the tables of `fields.ts`. It describes the fields of this reader's minor: a file of a
// newer minor may have more and still open (read-only), so the schema never rejects a file this
// reader opens, and what it rejects the reader refuses, except a field a newer minor added.
// `info` is the common metadata's schema, passed in so that this module imports no package and
// the web build's site metadata loads it in Node (as audio-core's project-schema.ts).
import {
  DOCUMENT_FIELDS,
  GLADDOC_MINOR,
  GLADDOC_SCHEMA,
  PART_FIELDS,
  PART_KINDS,
  PART_RULES,
} from './fields'

/** an entry path: relative, no `..` or `.` segment, no empty segment, no backslash */
const ENTRY_PATH = {
  type: 'string',
  pattern: '^(?!/)(?!.*//)(?!.*/$)(?!.*\\\\)(?!(.*/)?\\.{1,2}(/|$)).+$',
}
const STRING = { type: 'string' }

const PART: Record<(typeof PART_FIELDS)[number], object> = {
  part: ENTRY_PATH,
  kind: { enum: Object.keys(PART_KINDS) },
  file: ENTRY_PATH,
  dir: ENTRY_PATH,
  entities: ENTRY_PATH,
  root: { $ref: '#/$defs/root' },
  absent: { type: 'boolean' },
  rule: { enum: [...PART_RULES] },
}

const fields = (metadata: object): Record<(typeof DOCUMENT_FIELDS)[number], object> => ({
  format: { const: 'gladdoc' },
  schema: { const: GLADDOC_SCHEMA },
  minor: { type: 'integer', minimum: 0 },
  name: STRING,
  info: { ...metadata, additionalProperties: false },
  wrap: { type: 'boolean' },
  parts: { type: 'array', items: { $ref: '#/$defs/part' } },
  relTypes: { type: 'object', additionalProperties: STRING },
  extensions: { type: 'object' },
})

/**
 * The schema; `id` is the address it is published at, `metadata` the common metadata's schema
 * (`METADATA_JSON_SCHEMA`, @gladoffice/gladformat/metadata).
 */
export function gladdocSchema(id: string, metadata: object): Record<string, unknown> {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: id,
    title: `GladOffice .gladdoc document.json, schema ${GLADDOC_SCHEMA}`,
    description:
      `The envelope of a .gladdoc (docs/format/gladdoc.md) of schema ${GLADDOC_SCHEMA}, minor ${GLADDOC_MINOR}. ` +
      'A file of a newer minor may have more fields and still opens, read-only.',
    type: 'object',
    required: ['format', 'schema', 'parts'],
    additionalProperties: false,
    properties: fields(metadata),
    $defs: {
      root: {
        type: 'object',
        required: ['name', 'attrs'],
        additionalProperties: false,
        properties: {
          name: STRING,
          attrs: {
            type: 'array',
            items: { type: 'array', items: STRING, minItems: 2, maxItems: 2 },
          },
        },
      },
      part: {
        type: 'object',
        required: ['part', 'kind'],
        additionalProperties: false,
        properties: PART,
        allOf: Object.entries(PART_KINDS).map(([kind, required]) => ({
          if: { properties: { kind: { const: kind } }, required: ['kind'] },
          // the properties are named again only for the strict validators (strictRequired)
          then: {
            required: [...required],
            properties: Object.fromEntries(required.map((field) => [field, true])),
          },
        })),
      },
    },
  }
}
