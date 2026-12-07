// SPDX-License-Identifier: Apache-2.0
// The op that sets a document's Info (docs/spec/document-info.md, Agents): one entry, one
// check and one patch for every domain's catalog, so the in-app agents, the live tab and the
// CLI and MCP take the same fields. The check is metadata-op-check.ts, re-exported here.
// DOM-free and Node-free.
import { camelCase, type JsonSchema, type OpEntry } from '@gladoffice/platform/op-catalog'
import { METADATA_FIELDS, METADATA_JSON_SCHEMA, cleanMetadata, type Metadata } from './metadata'
import { INFO_OP, infoOpFields, type InfoOpOptions } from './metadata-op-check'

export { INFO_OP, infoOpError, infoOpFields, type InfoOpOptions } from './metadata-op-check'

/** `op` is the Info op under its name or its other casing (`set_document_info`, Op aliases). */
export const isInfoOp = (op: unknown): boolean => {
  const name = !!op && typeof op === 'object' ? (op as { op?: unknown }).op : undefined
  return typeof name === 'string' && camelCase(name) === INFO_OP
}

/** Info: the common metadata and the string fields of a domain's own (Office's subject…) */
export type InfoValues = Metadata & { [field: string]: unknown }

/** The op's JSON schema: the fields it takes, where "" or [] removes one. */
export function infoOpSchema(options: InfoOpOptions = {}): JsonSchema {
  const fields = options.fields ?? METADATA_FIELDS
  const common = fields.map((field) => {
    // "" removes a field, so the op takes the empty string the stored block never holds
    const { minLength: _min, ...rest } = METADATA_JSON_SCHEMA.properties[field] as JsonSchema & {
      minLength?: number
    }
    const removes = `${rest.type === 'array' ? '[]' : '""'} removes it`
    return [
      field,
      { ...rest, description: rest.description ? `${rest.description}; ${removes}` : removes },
    ]
  })
  return {
    type: 'object',
    properties: {
      op: { const: options.name ?? INFO_OP },
      ...Object.fromEntries(common),
      ...Object.fromEntries(
        (options.extra ?? []).map((field) => [
          field,
          { type: 'string', description: `the ${field}; "" removes it` },
        ]),
      ),
    },
    required: ['op'],
  }
}

/** What every catalog says about the op's fields. */
export const INFO_OP_NOTE =
  'the fields given are set, "" or [] removes one, the others stay; authors are {name, role?} with role author (default), composer, lyricist, arranger, artist, editor, translator or illustrator; license is an SPDX expression (licenseText for other terms or a URL); language is a list of BCP 47 tags, the primary first'

const TYPED: Record<string, string> = {
  keywords: '[string]',
  authors: '[{name, role?}]',
  language: '[string]',
}

/** The op's catalog entry in `group`; `about` says what Info is in this domain. */
export function infoOpEntry(group: string, about: string, options: InfoOpOptions = {}): OpEntry {
  const fields = infoOpFields(options).map((f) => `${f}?${TYPED[f] ? `: ${TYPED[f]}` : ''}`)
  return {
    op: options.name ?? INFO_OP,
    group,
    signature: `{${fields.join(', ')}}`,
    note: `${about}: ${INFO_OP_NOTE}`,
    schema: infoOpSchema(options),
  }
}

/** The fields an Info op sets (without `op`). */
export function infoOpPatch(op: Record<string, unknown>): InfoValues {
  const { op: _op, ...fields } = op
  return fields as InfoValues
}

/** `info` without its empty fields: the common metadata in field order, then `extra`. */
export function cleanInfo<T extends Metadata>(info: T, extra: readonly string[] = []): T {
  const out = cleanMetadata(info) as Record<string, unknown>
  const own = info as unknown as Record<string, unknown>
  for (const field of extra)
    if (typeof own[field] === 'string' && own[field]) out[field] = own[field]
  return out as unknown as T
}

/** `info` with an Info op's fields over it, without its emptied fields. */
export const patchInfo = <T extends Metadata>(
  info: T | undefined,
  patch: Metadata,
  extra: readonly string[] = [],
): T => cleanInfo({ ...info, ...patch } as T, extra)
