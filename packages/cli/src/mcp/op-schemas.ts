// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  compactSchema,
  DESCRIPTION_CHARS,
  schemaOpsArray,
  shortDescription,
} from '@gladoffice/platform/op-catalog'
import { readFileSync } from 'node:fs'
import type { JsonSchema } from '../op-catalog'
import { mcpSchemasPath } from '../resources'

/**
 * The typed parameter schemas of the MCP tools. Every client loads every tool schema into
 * the model context on every request, so an apply tool's `ops` are `{op: string}` items
 * without the op names (owner decision, 2026-11-19): `guide <domain>` lists the ops by group
 * and `guide <domain> [group]` gives their fields, read on demand (docs/spec/agent-editors.md,
 * Guides and the token budget), and a new op costs no tool-list bytes. The text catalog has
 * four small ops and stays typed. Nothing here validates a call; that stays with the CLI's
 * structured op errors (an unknown op name: `unknown_op` with `did_you_mean`).
 */

// The compaction is shared with the in-app agent catalogs (packages/platform/src/op-catalog.ts).
export { compactSchema, DESCRIPTION_CHARS, shortDescription }

const SCALAR: JsonSchema = {
  anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'null' }],
}

/** An apply tool's `ops`: op objects named by `op`; the guide lists the names. */
function opsArray(): JsonSchema {
  return {
    type: 'array',
    items: { type: 'object', properties: { op: { type: 'string' } }, required: ['op'] },
  }
}

/** `sheet_apply` cells: `{ cell, sheet?, value? | formula?, type?, style? }`; style is formatRange's format object. */
function cellsSchema(): JsonSchema {
  return {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        cell: { type: 'string' },
        sheet: { type: 'string' },
        value: SCALAR,
        formula: { type: 'string' },
        type: { type: 'string', enum: ['text'] },
        style: { type: 'object' },
      },
      required: ['cell'],
    },
  }
}

/** `create_xlsx` data: a 2-D array of cell values or dates, or `{ sheets: [{ name, rows }] }`. */
function xlsxDataSchema(): JsonSchema {
  const date: JsonSchema = {
    type: 'object',
    properties: { date: { type: 'string' } },
    required: ['date'],
  }
  const cell: JsonSchema = { anyOf: [...SCALAR.anyOf!, date] }
  const rows: JsonSchema = { type: 'array', items: { type: 'array', items: cell } }
  return {
    anyOf: [
      rows,
      {
        type: 'object',
        properties: {
          sheets: {
            type: 'array',
            items: {
              type: 'object',
              properties: { name: { type: 'string' }, rows },
              required: ['name', 'rows'],
            },
          },
        },
        required: ['sheets'],
      },
    ],
  }
}

export type TypedKey =
  | 'docs-ops'
  | 'sheets-ops'
  | 'slides-ops'
  | 'design-ops'
  | 'text-ops'
  | 'music-ops'
  | 'model3d-ops'
  | 'svg-ops'
  | 'audio-ops'
  | 'subtitles-ops'
  | 'image-ops'
  | 'pdf-ops'
  | 'cells'
  | 'xlsx-data'
  | 'content-pages'
  | 'object'
  | 'records'

export type TypedSchemas = Record<TypedKey, JsonSchema>

/**
 * Every typed parameter schema the tool table refers to. The built package reads them from
 * dist/mcp-schemas.json, written by build.mjs, so the MCP server lists its tools without
 * loading an engine (docs/spec/agent-connector.md#startup); the sources compute them.
 */
export async function loadTypedSchemas(): Promise<TypedSchemas> {
  const built = mcpSchemasPath()
  if (built) return JSON.parse(readFileSync(built, 'utf8')) as TypedSchemas
  return computeTypedSchemas()
}

/** The typed schemas from the engines' op catalogs (build.mjs writes them to dist/mcp-schemas.json). */
export async function computeTypedSchemas(): Promise<TypedSchemas> {
  const [{ loadCatalog }, { WRITE_CONTENT_INPUT }] = await Promise.all([
    import('../commands/guide-run'),
    import('@gladoffice/artboard/agent/content'),
  ])
  const text = await loadCatalog('text')
  return {
    'docs-ops': opsArray(),
    'sheets-ops': opsArray(),
    'slides-ops': opsArray(),
    'design-ops': opsArray(),
    'text-ops': schemaOpsArray(text!),
    'music-ops': opsArray(),
    'model3d-ops': opsArray(),
    'svg-ops': opsArray(),
    'audio-ops': opsArray(),
    'subtitles-ops': opsArray(),
    'image-ops': opsArray(),
    'pdf-ops': opsArray(),
    cells: cellsSchema(),
    'xlsx-data': xlsxDataSchema(),
    'content-pages': WRITE_CONTENT_INPUT.properties.pages as unknown as JsonSchema,
    object: { type: 'object' },
    // merge's data: one record (an object) or several (mail merge)
    records: { anyOf: [{ type: 'object' }, { type: 'array', items: { type: 'object' } }] },
  }
}

const FORBIDDEN = ['const', '$ref', '$defs', 'definitions', '$schema', 'oneOf', 'not', 'format']

/**
 * Constructs some MCP clients reject (Gemini refuses `type` arrays; strict OpenAI schemas
 * refuse `const` and `$ref`): every offending path, empty when the schema is clean.
 */
export function forbiddenConstructs(schema: unknown, path = '$'): string[] {
  if (Array.isArray(schema))
    return schema.flatMap((v, i) => forbiddenConstructs(v, `${path}[${i}]`))
  if (!schema || typeof schema !== 'object') return []
  const out: string[] = []
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    if (FORBIDDEN.includes(key)) out.push(`${path}.${key}`)
    if (key === 'type' && Array.isArray(value)) out.push(`${path}.type[]`)
    if (key === 'enum' && (!Array.isArray(value) || value.length === 0)) out.push(`${path}.enum`)
    if (key === 'properties' && value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value as Record<string, unknown>))
        out.push(...forbiddenConstructs(v, `${path}.${k}`))
    } else if (key !== 'enum' && key !== 'required')
      out.push(...forbiddenConstructs(value, `${path}.${key}`))
  }
  return out
}
