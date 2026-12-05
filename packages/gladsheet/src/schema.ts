// SPDX-License-Identifier: Apache-2.0
// The JSON Schema of a .gladsheet's workbook.json (docs/format/gladsheet.md, workbook.json),
// made from the table of `fields.ts`. It describes the fields of this reader's minor: a file of
// a newer minor may have more and still open (read-only), so the schema never rejects a file
// this reader opens, and what it rejects the reader refuses, except a field a newer minor added.
// `info` is the common metadata's schema, passed in so that this module imports no package and
// the web build's site metadata loads it in Node (as audio-core's project-schema.ts).
import { GLADSHEET_MINOR, GLADSHEET_SCHEMA, WORKBOOK_FIELDS } from './fields'

const STRING = { type: 'string' }

const fields = (metadata: object): Record<(typeof WORKBOOK_FIELDS)[number], object> => ({
  format: { const: 'gladsheet' },
  schema: { const: GLADSHEET_SCHEMA },
  minor: { type: 'integer', minimum: 0 },
  name: STRING,
  info: { ...metadata, additionalProperties: false },
  // an entry path: relative, no `..` or `.` segment, no empty segment, no backslash
  workbookPart: {
    type: 'string',
    pattern: '^(?!/)(?!.*//)(?!.*/$)(?!.*\\\\)(?!(.*/)?\\.{1,2}(/|$)).+$',
  },
  // a cell format's file name: the first 6 to 64 hex digits of the SHA-256 of its content
  defaultStyle: { type: 'string', pattern: '^[0-9a-f]{6,64}$' },
  // a sheet id: 6 characters of abcdefghijkmnpqrstuvwxyz23456789
  activeSheet: { type: 'string', pattern: '^[a-km-z2-9]{6}$' },
  extensions: { type: 'object' },
})

/**
 * The schema; `id` is the address it is published at, `metadata` the common metadata's schema
 * (`METADATA_JSON_SCHEMA`, @gladoffice/gladformat/metadata).
 */
export function gladsheetSchema(id: string, metadata: object): Record<string, unknown> {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: id,
    title: `GladOffice .gladsheet workbook.json, schema ${GLADSHEET_SCHEMA}`,
    description:
      `The envelope of a .gladsheet (docs/format/gladsheet.md) of schema ${GLADSHEET_SCHEMA}, minor ${GLADSHEET_MINOR}. ` +
      'A file of a newer minor may have more fields and still opens, read-only.',
    type: 'object',
    required: ['format', 'schema', 'workbookPart'],
    additionalProperties: false,
    properties: fields(metadata),
  }
}
