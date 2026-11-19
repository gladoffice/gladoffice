// SPDX-License-Identifier: Apache-2.0
/**
 * Browser-safe helpers shared by the op catalogs (text, design) that the CLI, the
 * MCP server and the in-app agent all use. No Node APIs, no zod: the catalogs
 * bring their own schemas. Not re-exported by the package index, so the shell's
 * initial bundle never carries it (import `@gladoffice/platform/op-catalog`).
 */

// op and field aliases (op-alias.ts), from this entry like every other catalog helper
export {
  camelCase,
  canonicalOpName,
  normalizeOp,
  normalizeOps,
  opAliasIndex,
  snakeCase,
  type OpAliasEntry,
  type OpAliasIndex,
  type OpAliasOptions,
} from './op-alias'

export type GuideDomain =
  | 'slides'
  | 'docs'
  | 'sheets'
  | 'design'
  | 'text'
  | 'music'
  | '3d'
  | 'svg'
  | 'audio'
  | 'image'
  | 'pdf'

/** The subset of JSON Schema the op catalogs use (zod's output and the docs tool schemas). */
export interface JsonSchema {
  type?: string | string[]
  const?: unknown
  enum?: unknown[]
  properties?: Record<string, JsonSchema>
  required?: string[]
  items?: JsonSchema
  anyOf?: JsonSchema[]
  oneOf?: JsonSchema[]
  description?: string
  [key: string]: unknown
}

export interface OpEntry {
  op: string
  group: string
  /** the fields as an agent writes them; printed after the op name */
  signature: string
  note?: string
  /** false: the app accepts the op but the CLI cannot run it headless */
  available?: false
  reason?: string
  /** input schema of the op object (sheets, docs content ops) */
  schema?: JsonSchema
  /** docs block ops: whether `target` is required, optional or refused */
  target?: 'required' | 'optional' | 'none'
  keys?: string[]
  /** slides: the group guide's markdown for this op */
  doc?: string
  examples?: string[]
  /** other names the op is accepted under (op-alias.ts) */
  aliases?: string[]
  /** alias field → the field it stands for (op-alias.ts) */
  fieldAliases?: Record<string, string>
}

export interface OpGroupEntry {
  name: string
  summary?: string
  ops: string[]
}

/** A catalog before the CLI adds its fingerprint. */
export interface OpCatalogBody {
  domain: GuideDomain
  groups: OpGroupEntry[]
  ops: OpEntry[]
}

/** Reasons an op batch fails (a subset of the CLI's error reasons). */
export type OpFailureReason =
  'unknown_op' | 'unknown_field' | 'op_rejected' | 'out_of_range' | 'target_not_found'

export interface OpFailure {
  index: number
  op: string
  error: string
  reason: OpFailureReason
  valid_range?: [number, number]
  available?: string[]
  supported?: string[]
  usage?: string
  /** unknown_field: the field, with its path when nested */
  field?: string
  did_you_mean?: string
}

/** A rejected op inside a batch; the batch runner turns it into an `OpFailure`. */
export class OpError extends Error {
  constructor(
    message: string,
    readonly reason: OpFailureReason = 'op_rejected',
    readonly extra: Partial<OpFailure> = {},
  ) {
    super(message)
  }
}

/** `{a, b?}`: the op's fields (without `op`), optional ones marked. */
export function signatureOf(schema: JsonSchema): string {
  const required = new Set(schema.required ?? [])
  const fields = Object.keys(schema.properties ?? {})
    .filter((k) => k !== 'op')
    .map((k) => `${k}${required.has(k) ? '' : '?'}`)
  return `{${fields.join(', ')}}`
}

/** Sorted-key JSON, so equal values give equal text whatever their key order. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    const keys = Object.keys(value as Record<string, unknown>).sort()
    return `{${keys
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

// ── typo suggestions ──────────────────────────────────────────────────

/** Optimal-string-alignment distance: one transposition counts as one edit, so "blod" is one step from "bold". */
function distance(a: string, b: string): number {
  const rows = a.length + 1
  const cols = b.length + 1
  const d: number[] = new Array(rows * cols)
  for (let i = 0; i < rows; i++) d[i * cols] = i
  for (let j = 0; j < cols; j++) d[j] = j
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let v = Math.min(
        d[(i - 1) * cols + j]! + 1,
        d[i * cols + j - 1]! + 1,
        d[(i - 1) * cols + j - 1]! + cost,
      )
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, d[(i - 2) * cols + j - 2]! + 1)
      }
      d[i * cols + j] = v
    }
  }
  return d[rows * cols - 1]!
}

/** Bounds for typo suggestion: distance() is quadratic, so cap inputs. */
export const MAX_SUGGEST_INPUT_CHARS = 64
export const MAX_SUGGEST_CANDIDATES = 500
export const MAX_SUGGEST_CANDIDATE_CHARS = 128

/** The closest candidate when the typo is small enough to be a typo; undefined when nothing is near. */
export function didYouMean(input: string, candidates: Iterable<string>): string | undefined {
  const needle = input.toLowerCase().slice(0, MAX_SUGGEST_INPUT_CHARS)
  if (!needle) return undefined
  const budget = Math.max(2, Math.floor(needle.length / 3))
  let best: { name: string; d: number } | undefined
  let scanned = 0
  for (const name of candidates) {
    if (scanned >= MAX_SUGGEST_CANDIDATES) break
    scanned += 1
    if (name.length > MAX_SUGGEST_CANDIDATE_CHARS) continue
    const d = distance(needle, name.toLowerCase())
    if (d > budget || d >= needle.length || (best && d >= best.d)) continue
    best = { name, d }
  }
  return best?.name
}

// ── unknown fields (docs/spec/agent-editors.md, Op aliases and unknown fields) ──

/** The field a misspelt or shortened one stands for (`legend` → `legendPos`). */
export function closestField(key: string, allowed: readonly string[]): string | undefined {
  const lower = key.toLowerCase()
  return (
    didYouMean(key, allowed) ??
    (lower.length >= 4 ? allowed.find((name) => name.toLowerCase().startsWith(lower)) : undefined)
  )
}

/** The one wording of an unknown field in every domain; `path` is the nested field's parent. */
export function unknownFieldMessage(field: string, allowed: readonly string[], path = ''): string {
  const at = path ? `${path}.` : ''
  const guess = closestField(field, allowed)
  return `unknown field "${at}${field}"${guess ? ` (did you mean "${at}${guess}"?)` : ''}; fields: ${allowed.join(', ') || 'none'}`
}

const UNKNOWN_FIELD = /\bunknown fields? "([^"]+)"(?: \(did you mean "([^"]+)"\?\))?/

/** The field and suggestion of an unknown-field message (the first, when it names several). */
export function unknownFieldOf(
  message: string,
): { field: string; did_you_mean?: string } | undefined {
  const m = UNKNOWN_FIELD.exec(message)
  if (!m) return undefined
  return m[2] ? { field: m[1]!, did_you_mean: m[2] } : { field: m[1]! }
}

/** A validator's message as an `OpError`: `unknown_field` with its field when it says so, else `op_rejected`. */
export function rejectedOp(message: string, extra: Partial<OpFailure> = {}): OpError {
  const unknown = unknownFieldOf(message)
  return unknown
    ? new OpError(message, 'unknown_field', { ...extra, ...unknown })
    : new OpError(message, 'op_rejected', extra)
}

/** The refusal of the first field of `op` that `schema` does not list (top level), else undefined. */
export function schemaFieldError(
  op: Record<string, unknown>,
  schema: JsonSchema,
  extra: Partial<OpFailure> = {},
): OpError | undefined {
  const allowed = Object.keys(schema.properties ?? {}).filter((k) => k !== 'op')
  const field = Object.keys(op).find((k) => k !== 'op' && !allowed.includes(k))
  return field === undefined ? undefined : rejectedOp(unknownFieldMessage(field, allowed), extra)
}

// ── compact tool schemas ───────────────────────────────────────────────

/** Longest op description kept in a tool schema. */
export const DESCRIPTION_CHARS = 60

/** Keys that only constrain or annotate; the op runner rejects the value with a better message. */
const DROPPED_KEYS = new Set([
  'description',
  'title',
  'default',
  'examples',
  'pattern',
  'format',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minItems',
  'maxItems',
  'uniqueItems',
  'propertyNames',
  'additionalProperties',
  '$schema',
  'id',
  '$id',
])

/** Object nesting kept under an op; deeper objects are a bare `object` (the guide and the usage line of a rejected op have the rest). */
export const MAX_DEPTH = 2

/** What a guide keeps that a tool schema drops: field descriptions and every nesting level. */
export interface CompactKeep {
  descriptions?: boolean
  depth?: number
}

/**
 * The client-safe subset of JSON Schema: no `type` arrays, no `const`, no `$ref`, no
 * leaf descriptions; `oneOf` becomes `anyOf`, nested unions are flattened and deduplicated.
 */
export function compactSchema(schema: JsonSchema, depth = 0, keep?: CompactKeep): JsonSchema {
  const variants = unionVariants(schema, depth, keep)
  if (variants) return variants.length === 1 ? variants[0]! : { anyOf: variants }
  if (Array.isArray(schema.type)) {
    if (schema.type.length !== 1) {
      const split = dedupeSchemas(
        schema.type.map((t) => compactSchema({ ...schema, type: t }, depth, keep)),
      )
      return split.length === 1 ? split[0]! : { anyOf: split }
    }
    const { type: _types, ...rest } = schema
    return compactSchema({ ...rest, type: schema.type[0]! }, depth, keep)
  }
  const maxDepth = keep?.depth ?? MAX_DEPTH
  const out: JsonSchema = {}
  for (const [key, value] of Object.entries(schema)) {
    if (value === undefined) continue
    if (key === 'description' && keep?.descriptions && typeof value === 'string') {
      out.description = value
    } else if (DROPPED_KEYS.has(key)) {
      continue
    } else if (key === 'const') {
      out.enum = [value]
    } else if (key === 'properties') {
      if (depth >= maxDepth) continue
      out.properties = Object.fromEntries(
        Object.entries(value as Record<string, JsonSchema>).map(([k, v]) => [
          k,
          compactSchema(v, depth + 1, keep),
        ]),
      )
    } else if (key === 'items') {
      out.items = compactSchema(value as JsonSchema, depth, keep)
    } else if (key === 'required') {
      if (depth < maxDepth && (value as string[]).length) out.required = value as string[]
    } else if (key === 'enum') {
      out.enum = value as unknown[]
    } else if (key === 'type') {
      out.type = value as string
    }
  }
  if (out.enum) delete out.type
  return out
}

function unionVariants(
  schema: JsonSchema,
  depth: number,
  keep: CompactKeep | undefined,
): JsonSchema[] | undefined {
  const raw = schema.anyOf ?? schema.oneOf
  if (!raw) return undefined
  const flat: JsonSchema[] = []
  for (const v of raw) {
    const c = compactSchema(v, depth, keep)
    if (c.anyOf && Object.keys(c).length === 1) flat.push(...c.anyOf)
    else flat.push(c)
  }
  return dedupeSchemas(flat)
}

/** Drops schemas equal to an earlier one (by JSON text). */
export function dedupeSchemas(schemas: JsonSchema[]): JsonSchema[] {
  const seen = new Set<string>()
  return schemas.filter((s) => {
    const key = JSON.stringify(s)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** The first line of a note, cut at a word near DESCRIPTION_CHARS. */
export function shortDescription(text: string | undefined): string | undefined {
  if (!text) return undefined
  const line = text.replace(/\s+/g, ' ').trim()
  if (!line) return undefined
  if (line.length <= DESCRIPTION_CHARS) return line
  const cut = line.slice(0, DESCRIPTION_CHARS - 1)
  const space = cut.lastIndexOf(' ')
  return `${space > DESCRIPTION_CHARS / 2 ? cut.slice(0, space) : cut}…`
}

/** One `anyOf` variant of an ops array: the `op` literal, its fields and a short description. */
export function opVariant(
  entry: OpEntry,
  fields: { properties: Record<string, JsonSchema>; required: string[] },
  description: string | undefined,
): JsonSchema {
  const out: JsonSchema = {
    type: 'object',
    properties: { op: { enum: [entry.op] }, ...fields.properties },
    required: ['op', ...fields.required],
  }
  if (description) out.description = description
  return out
}

/** The variant of an op whose catalog entry carries a JSON schema (sheets, text, design). */
export function schemaVariant(entry: OpEntry): JsonSchema {
  const schema = compactSchema(entry.schema ?? { type: 'object' })
  const { op: _op, ...properties } = schema.properties ?? {}
  const required = (schema.required ?? []).filter((k) => k !== 'op')
  return opVariant(entry, { properties, required }, shortDescription(entry.note))
}

/** `{ type: "array", items: { anyOf: [one object per callable op] } }` for a schema catalog. */
export function schemaOpsArray(catalog: Pick<OpCatalogBody, 'ops'>): JsonSchema {
  const items = catalog.ops.filter((e) => e.available !== false).map(schemaVariant)
  return { type: 'array', items: { anyOf: items } }
}

// ── guides read on demand (docs/spec/agent-editors.md, Guides and the token budget) ──

/** The name every surface's guide tool has, as the CLI command and the MCP tool. */
export const GUIDE_TOOL = 'guide'

/** One topic of a surface's guide: an op group, a group of tools or a prose guide. */
export interface GuideTopic {
  name: string
  /** one line for the guide tool's description */
  summary: string
  text(): string
}

/** What a tool definition needs (agent-core's `AgentToolDef`, without importing it). */
export interface GuideToolDef {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

/**
 * The `guide {topic}` read tool: its description lists the topics, so the model knows
 * what to read before it writes an op or calls a tool it has not used yet.
 */
export function guideTool(topics: readonly GuideTopic[]): GuideToolDef {
  return {
    name: GUIDE_TOOL,
    description: `The fields, rules and examples of a group of ops or tools. Read a topic before the first use of anything in it. Topics: ${topics
      .map((t) => `${t.name} (${t.summary})`)
      .join('; ')}.`,
    inputSchema: {
      type: 'object',
      properties: { topic: { enum: topics.map((t) => t.name) } },
      required: ['topic'],
    },
  }
}

/** The text of the asked topic, or a refusal that lists the topics. */
export function readGuide(
  topics: readonly GuideTopic[],
  input: Record<string, unknown>,
): { output: string; isError?: true } {
  const name = typeof input.topic === 'string' ? input.topic.trim() : ''
  const topic = topics.find((t) => t.name === name)
  if (topic) return { output: topic.text() }
  const names = topics.map((t) => t.name)
  const guess = name ? didYouMean(name, names) : undefined
  return {
    output: `${name ? `Unknown topic "${name}"` : 'topic is required'}${guess ? ` (did you mean "${guess}"?)` : ''}. Topics: ${names.join(', ')}.`,
    isError: true,
  }
}

/** A catalog's `ops` parameter by op name only; each op's fields are in its group's guide topic. */
export function opNamesArray(catalog: Pick<OpCatalogBody, 'ops'>): JsonSchema {
  return {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        op: { enum: catalog.ops.filter((e) => e.available !== false).map((e) => e.op) },
      },
      required: ['op'],
    },
  }
}

/** The guide schema of one op or tool input: types, enums, required and descriptions, no limits. */
export function guideSchema(schema: JsonSchema): JsonSchema {
  return compactSchema(schema, 0, { descriptions: true, depth: Infinity })
}

/** One topic per group of a schema catalog: each op with its note and its fields as JSON schema. */
export function opGroupTopics(
  catalog: Pick<OpCatalogBody, 'groups' | 'ops'>,
  extra: Partial<Record<string, string[]>> = {},
): GuideTopic[] {
  return catalog.groups.map((group) => ({
    name: group.name,
    summary: group.summary ?? group.ops.join(', '),
    text: () => {
      const lines: string[] = []
      for (const op of group.ops) {
        const entry = catalog.ops.find((e) => e.op === op)
        if (!entry || entry.available === false) continue
        const { properties = {}, required = [] } = guideSchema(entry.schema ?? {})
        const { op: _op, ...fields } = properties
        const needed = required.filter((k) => k !== 'op')
        lines.push(
          `${op}${entry.note ? `: ${entry.note}` : ''}`,
          `  fields ${JSON.stringify(fields)}${needed.length ? ` required ${needed.join(', ')}` : ''}`,
          ...(entry.examples ?? []).map((example) => `  e.g. ${example}`),
        )
      }
      return [...lines, ...(extra[group.name] ?? [])].join('\n')
    },
  }))
}

/** A topic made of whole tools: each tool's full description and input schema. */
export function toolTopic(
  name: string,
  summary: string,
  tools: readonly GuideToolDef[],
  notes: string[] = [],
): GuideTopic {
  return {
    name,
    summary,
    text: () =>
      [
        ...notes,
        ...tools.flatMap((tool) => [
          `${tool.name}: ${tool.description}`,
          `  input ${JSON.stringify(guideSchema(tool.inputSchema as JsonSchema))}`,
        ]),
      ].join('\n'),
  }
}

/**
 * How a tool of a guide topic is advertised: its first sentence, where its fields are,
 * and a compact schema (names, types, enums, required). The full definition stays the
 * one the surface validates against.
 */
export function advertisedTool<T extends GuideToolDef>(tool: T, topic: string): T {
  const first = /^(.+?[.!?])(\s|$)/s.exec(tool.description.replace(/\s+/g, ' ').trim())?.[1]
  return {
    ...tool,
    description: `${first ?? tool.description} Fields and rules: ${GUIDE_TOOL} ${topic}.`,
    // top-level fields only: nested objects are a bare `object` here and spelled out in the guide
    inputSchema: compactSchema(tool.inputSchema as JsonSchema, 0, { depth: 1 }) as Record<
      string,
      unknown
    >,
  }
}
