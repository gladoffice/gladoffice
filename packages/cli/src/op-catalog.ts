// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { createHash } from 'node:crypto'

import {
  canonicalJson,
  type GuideDomain,
  type JsonSchema,
  type OpCatalogBody,
  type OpEntry,
} from '@gladoffice/platform/op-catalog'

// The catalog types are shared with the in-app agent (packages/platform/src/op-catalog.ts).
export type { GuideDomain, JsonSchema, OpEntry }

export interface OpCatalog extends OpCatalogBody {
  fingerprint: string
}

export function withFingerprint(catalog: OpCatalogBody): OpCatalog {
  return {
    domain: catalog.domain,
    fingerprint: fingerprint(catalog),
    groups: catalog.groups,
    ops: catalog.ops,
  }
}

export function fingerprint(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex').slice(0, 12)
}

/** The notation line of every guide that prints compact signatures. */
export const FIELD_NOTATION =
  'Field notation: bare = string, n = number, bool = boolean, ? = optional, a|b = one of; a number shows its range and unit where it has them: n(-60..12 dB), n(≥0 seconds), n(0..1 fraction).'

const WIDTH = 110

/**
 * `{sheet?, range, format: {bold?: bool|null, …}}` from an object schema: strings stay bare,
 * numbers are `n` with their range and unit when the schema gives them (`gainDb?: n(-60..12 dB)`,
 * from minimum/maximum and the description's first phrase), enums list their values, unions join
 * with `|`. Long signatures break one field per line, and a union of objects one variant per line.
 */
export function signatureFromSchema(schema: JsonSchema, skip: readonly string[] = ['op']): string {
  const fields = fieldList(schema, skip)
  const line = `{${fields.join(', ')}}`
  if (line.length <= WIDTH) return line
  return `{\n${fields.map((f) => `    ${f.replace(/\}\|\{/g, '}\n        | {')}`).join(',\n')}\n  }`
}

function fieldList(schema: JsonSchema, skip: readonly string[]): string[] {
  const required = new Set(schema.required ?? [])
  return Object.entries(schema.properties ?? {})
    .filter(([key]) => !skip.includes(key))
    .map(([key, value]) => {
      const type = typeText(value, false, value.description)
      return `${key}${required.has(key) ? '' : '?'}${type ? `: ${type}` : ''}`
    })
}

function typeText(schema: JsonSchema, inUnion = false, hint?: string): string {
  if (schema.const !== undefined) return JSON.stringify(schema.const)
  if (schema.enum) return schema.enum.map(String).join('|')
  const variants = schema.anyOf ?? schema.oneOf
  const description = schema.description ?? hint
  if (variants) return variants.map((v) => typeText(v, true, description)).join('|')
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : []
  if (types.length === 0) return 'any'
  if (types.length > 1)
    return types
      .map((t) =>
        t === 'number' || t === 'integer'
          ? numberLabel(schema, description)
          : t === 'object' && schema.properties
            ? `{${fieldList(schema, []).join(', ')}}`
            : scalarLabel(t, true),
      )
      .join('|')
  const [type] = types
  if (type === 'number' || type === 'integer') return numberLabel(schema, description)
  if (type === 'array')
    return `[${schema.items ? typeText(schema.items, true, schema.items.description ?? description) : 'any'}]`
  if (type === 'object') {
    if (
      !schema.properties &&
      schema.additionalProperties &&
      typeof schema.additionalProperties === 'object'
    ) {
      return `{"<key>": ${typeText(schema.additionalProperties as JsonSchema, true)}}`
    }
    return `{${fieldList(schema, []).join(', ')}}`
  }
  return scalarLabel(type!, inUnion)
}

const SAFE = Number.MAX_SAFE_INTEGER
const bound = (v: unknown): v is number => typeof v === 'number' && Math.abs(v) < SAFE

/**
 * `n(-60..12 dB)`: the schema's bounds and the description's first phrase when it is short
 * (`'dB, -60 to 12, default 0'` gives `dB`); a phrase that states its own range is used alone.
 */
function numberLabel(schema: JsonSchema, description: string | undefined): string {
  const min = bound(schema.minimum)
    ? schema.minimum
    : bound(schema.exclusiveMinimum)
      ? schema.exclusiveMinimum
      : undefined
  const max = bound(schema.maximum)
    ? schema.maximum
    : bound(schema.exclusiveMaximum)
      ? schema.exclusiveMaximum
      : undefined
  const text = description ?? ''
  const said = DESCRIBED_RANGE.exec(text)
  const range =
    min !== undefined && max !== undefined
      ? `${min}..${max}`
      : said
        ? `${said[1]}..${said[2]}`
        : min !== undefined
          ? `≥${min}`
          : max !== undefined
            ? `≤${max}`
            : ''
  const unit = unitOf(text) ?? ''
  const note = [range, unit].filter(Boolean).join(' ')
  return note ? `n(${note})` : 'n'
}

/**
 * the unit a description names, as the compact signature shows it; inches only right after a
 * number ("0.5in"), since the word "in" is everywhere in prose ("steps in the key", "0-11 in
 * PowerPoint's order"); never a plural or optional ending glued to a word ("http(s)", "bar(s)")
 */
const UNIT =
  /(?<![\w'’-]|\w\()(px|pt|EMU|twips|%|dBFS|dB|LUFS|kHz|Hz|seconds|ms|s|degrees|°|semitones|cents|MIDI|BPM|beats|bars|em|cm|mm|metres|fraction|multiple|[01]-based)(?![\w'’])|(?<=\d ?)(in)(?![\w'’]|(?<=\d in)\s+[A-Za-z])/

/** The unit a field's description names (`dB`, `px`, `1-based`), or undefined. */
export function unitOf(description: string): string | undefined {
  const found = UNIT.exec(description)
  return found?.[1] ?? found?.[2]
}

/** a range a description states: "-60 to 12", "0-1", "1..16" */
const DESCRIBED_RANGE = /(-?\d+(?:\.\d+)?)\s*(?:to|–|\.\.|-)\s*(-?\d+(?:\.\d+)?)(?![\w-])/

function scalarLabel(type: string, inUnion: boolean): string {
  switch (type) {
    case 'string':
      return inUnion ? 'string' : ''
    case 'number':
    case 'integer':
      return 'n'
    case 'boolean':
      return 'bool'
    default:
      return type
  }
}

/** Group headings with one signature line per op (and its note): the text form of a catalog. */
export function renderGroups(catalog: OpCatalog, group?: string): string[] {
  const lines: string[] = []
  for (const g of catalog.groups) {
    if (group && g.name !== group) continue
    lines.push(
      `${g.name[0]!.toUpperCase()}${g.name.slice(1)}${g.summary ? ` (${g.summary})` : ''}:`,
    )
    for (const op of g.ops) lines.push(...opLines(catalog.ops.find((e) => e.op === op)!))
  }
  return lines
}

/** `Examples:` and one line per example of the group's ops (of every op without a group). */
export function groupExamples(catalog: OpCatalog, group?: string): string[] {
  const examples = catalog.ops
    .filter((e) => (!group || e.group === group) && e.examples?.length)
    .flatMap((e) => e.examples!)
  return examples.length ? ['', 'Examples:', ...examples.map((x) => `  ${x}`)] : []
}

export function opLines(entry: OpEntry): string[] {
  if (entry.available === false) return [`  ${entry.op} — not available headless: ${entry.reason}`]
  const head = `  ${entry.op} ${entry.signature}`
  return entry.note ? [head, `    — ${entry.note}`] : [head]
}
