// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Checking a tool call's arguments against its JSON schema before it runs (loop.ts).
import type { AgentToolDef } from './types'

/**
 * Whether a property's own JSON Schema declares null as an acceptable value.
 * A tool that genuinely takes null (e.g. clearing a style value) says so in
 * the schema, so the required-field check must not reject it. Covers the
 * spellings in use: `type: ['string','null']`, OpenAPI/Gemini `nullable: true`,
 * an enum listing null, and an anyOf/oneOf branch typed null.
 */
function schemaAcceptsNull(schema: unknown): boolean {
  if (!schema || typeof schema !== 'object') return false
  const s = schema as {
    type?: unknown
    nullable?: unknown
    enum?: unknown
    anyOf?: unknown
    oneOf?: unknown
  }
  if (s.nullable === true) return true
  // `type` is a bare "null" in an anyOf/oneOf branch, a list in `type: ['string','null']`
  if (s.type === 'null') return true
  if (Array.isArray(s.type) && s.type.includes('null')) return true
  if (Array.isArray(s.enum) && s.enum.includes(null)) return true
  for (const branch of [s.anyOf, s.oneOf]) {
    if (Array.isArray(branch) && branch.some((b) => schemaAcceptsNull(b))) return true
  }
  return false
}

/**
 * Required fields the model left out of a tool call, per the tool's JSON
 * Schema. Providers turn an empty argument stream into `{}` without an
 * inputError (the model wrote prose instead of arguments, or a gateway dropped
 * the argument stream), so without this check the empty object reaches the
 * skill and fails with a tool-specific message instead of a targeted retry.
 * `null` counts as missing too: a garbled field arrives as `"ops": null`, and
 * downstream coercion (Number(null) === 0) would pass a silently wrong value
 * to the tool. A field whose schema declares null as valid is exempt.
 */
export function missingRequiredFields(
  tool: AgentToolDef | undefined,
  input: Record<string, unknown>,
): string[] {
  const required = tool?.inputSchema.required
  if (!Array.isArray(required)) return []
  const properties = tool?.inputSchema.properties
  const propSchema = (field: string): unknown =>
    properties && typeof properties === 'object' && !Array.isArray(properties)
      ? (properties as Record<string, unknown>)[field]
      : undefined
  return required.filter((field): field is string => {
    if (typeof field !== 'string') return false
    const value = input[field]
    if (value === undefined) return true
    return value === null && !schemaAcceptsNull(propSchema(field))
  })
}

/** Plain object (not null, not an array) — the only schema/value shape we walk into */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Nesting cap for `items`; a value deeper than this is passed through unvalidated */
const MAX_SCHEMA_DEPTH = 4

/**
 * Why one value contradicts one property schema, or undefined when it is fine.
 * Deliberately not a JSON Schema implementation: only the keywords this repo's
 * tools actually declare are honoured, and a schema that declares none of them
 * always returns undefined so a permissive or schema-less tool keeps working.
 */
function schemaViolation(
  value: unknown,
  schema: Record<string, unknown>,
  depth: number,
): string | undefined {
  if (depth > MAX_SCHEMA_DEPTH) return undefined
  // enum: only trusted when every member is a primitive, otherwise comparing
  // would need a deep-equality walk this does not do
  const allowed = schema.enum
  if (
    Array.isArray(allowed) &&
    allowed.every((v) => v === null || (!isPlainRecord(v) && typeof v !== 'function'))
  ) {
    if (!allowed.some((v) => Object.is(v, value))) {
      return `expected one of ${allowed.map((v) => JSON.stringify(v)).join(', ')}`
    }
  }
  // type: a string, or an array of strings. Keywords we do not model are dropped
  // from the list; an all-unknown list means "unconstrained", not "invalid".
  const declared = (Array.isArray(schema.type) ? schema.type : [schema.type]).filter(
    (t): t is string => typeof t === 'string',
  )
  const typeNames = declared.filter((t) => TYPE_CHECKS[t])
  if (typeNames.length > 0 && !typeNames.some((t) => TYPE_CHECKS[t]!(value))) {
    return `expected ${typeNames.join(' or ')}`
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    // draft-04 spells exclusivity as a boolean sibling; honour it so the
    // boundary value is not rejected by an inclusive check
    if (
      typeof schema.minimum === 'number' &&
      schema.exclusiveMinimum !== true &&
      value < schema.minimum
    ) {
      return `must be >= ${schema.minimum}`
    }
    if (
      typeof schema.maximum === 'number' &&
      schema.exclusiveMaximum !== true &&
      value > schema.maximum
    ) {
      return `must be <= ${schema.maximum}`
    }
  }
  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      return `must be at least ${schema.minLength} characters`
    }
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
      return `must be at most ${schema.maxLength} characters`
    }
  }
  // items: only the single-schema form; a tuple (array of schemas) is out of scope
  if (Array.isArray(value) && isPlainRecord(schema.items)) {
    for (let i = 0; i < value.length; i++) {
      const bad = schemaViolation(value[i], schema.items, depth + 1)
      if (bad) return `item ${i} ${bad}`
    }
  }
  return undefined
}

/** JSON Schema primitive types this repo's tools declare; NaN is not a valid number */
const TYPE_CHECKS: Record<string, (value: unknown) => boolean> = {
  string: (v) => typeof v === 'string',
  number: (v) => typeof v === 'number' && Number.isFinite(v),
  integer: (v) => typeof v === 'number' && Number.isInteger(v),
  boolean: (v) => typeof v === 'boolean',
  array: (v) => Array.isArray(v),
  object: (v) => isPlainRecord(v),
  null: (v) => v === null,
}

/**
 * Fields the model *sent* but whose value contradicts the tool's own JSON
 * Schema ({"count": "twelve"}, {"rows": 999999999999} against a bounded
 * integer). Such a value otherwise reaches the tool, which coerces it
 * (Number("twelve") -> NaN, a capped range silently clamped) and returns a
 * confident wrong answer — where missingRequiredFields would have produced a
 * targeted retry instead.
 *
 * Only `properties` are inspected, and a field with no declared constraints is
 * never reported: a tool with an empty, missing, or non-JSON-Schema inputSchema
 * (this repo has `{}` and `{ type: 'object' }` tools) validates nothing, exactly
 * as before. Absent fields are skipped — they belong to missingRequiredFields.
 */
export function invalidArgumentFields(
  tool: AgentToolDef | undefined,
  input: Record<string, unknown>,
): string[] {
  // `?.` on inputSchema as well: a tool can arrive over IPC without one
  const properties = tool?.inputSchema?.properties
  if (!isPlainRecord(properties)) return []
  const violations: string[] = []
  for (const [field, fieldSchema] of Object.entries(properties)) {
    if (!isPlainRecord(fieldSchema)) continue
    const value = input[field]
    if (value === undefined) continue
    const violation = schemaViolation(value, fieldSchema, 0)
    if (violation) violations.push(`"${field}" ${violation}`)
  }
  return violations
}
