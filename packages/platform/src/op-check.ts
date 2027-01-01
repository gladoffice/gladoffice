// SPDX-License-Identifier: Apache-2.0
/**
 * What running an op needs, the user's own edits included: its refusal, the unknown-field
 * check and the typo suggestion. Apart from the tool schemas and guides of `op-catalog.ts`,
 * which only an assistant and the CLI read, so an editor's first open does not load those
 * (apps/web/config/shared-helpers.ts, opCheck). Imported as `@gladoffice/platform/op-catalog`.
 */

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
  readonly reason: OpFailureReason
  readonly extra: Partial<OpFailure>
  constructor(
    message: string,
    reason: OpFailureReason = 'op_rejected',
    extra: Partial<OpFailure> = {},
  ) {
    super(message)
    this.reason = reason
    this.extra = extra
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

/** verbs agents reach for, as the catalogues name them (docs/spec/agent-editors.md, unknown_op) */
const VERB_ALIASES: Record<string, string> = {
  remove: 'delete',
  copy: 'duplicate',
  new: 'add',
  insert: 'add',
  create: 'add',
  change: 'set',
  update: 'set',
}

/** The op an unknown name stands for: `removeTrack` → `deleteTrack`, `addSlide` → `addBlankSlide`. */
export function closestOp(op: string, supported: readonly string[]): string | undefined {
  const [, verb = '', rest = ''] = /^([a-z]+)([A-Z]\w*)$/.exec(op) ?? []
  const synonym = VERB_ALIASES[verb] ? VERB_ALIASES[verb] + rest : undefined
  // before the spelling: removeTrack is two letters from moveTrack
  if (synonym && supported.includes(synonym)) return synonym
  return (
    didYouMean(op, supported) ??
    (synonym ? didYouMean(synonym, supported) : undefined) ??
    (verb
      ? supported.find((n) => n.startsWith(VERB_ALIASES[verb] ?? verb) && n.endsWith(rest))
      : undefined) ??
    // a shortened name (setHeading) is a prefix of the real one (setHeadingLevel); last, or
    // addSlide would be addSlideWithLayout
    closestField(op, supported)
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
