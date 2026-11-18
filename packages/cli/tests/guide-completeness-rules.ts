// SPDX-License-Identifier: Apache-2.0
// The guide completeness rule (docs/spec/agent-editors.md, Guide completeness): every numeric
// op field says its unit and its range. Test-only; shared by guide-completeness.test.ts.
import type { JsonSchema, OpCatalog, OpEntry } from '../src/op-catalog'

/** A unit word in a description, or a unit suffix in the field name (widthPx, gainDb). */
const UNIT_WORDS = [
  'px',
  'pixels?',
  'pt',
  'points?',
  'emu',
  'twips?',
  'percent',
  'dbfs',
  'db',
  'lufs',
  'hz',
  'khz',
  'sec',
  'seconds?',
  'ms',
  'milliseconds?',
  'degrees?',
  'deg',
  'radians?',
  'semitones?',
  'cents?',
  'midi',
  'bpm',
  'beats?',
  'bars?',
  'ticks?',
  'quarters?',
  'octaves?',
  'velocity',
  'fraction',
  'ratio',
  'multiple',
  'multiplier',
  'factor',
  'times',
  'count',
  'number of',
  'index',
  '0-based',
  '1-based',
  'cm',
  'mm',
  'in',
  'inch(?:es)?',
  'lines?',
  'rows?',
  'columns?',
  'frames?',
  'fps',
  'samples?',
  'steps?',
  'characters?',
  'chars',
  'pages?',
  'em',
  'units?',
  'metres?',
  'meters?',
  'layers?',
  'voices?',
  'notes?',
  'seed',
  'channels?',
]
const UNIT_RE = new RegExp(
  `(?:%|°|×|\\b0\\s*(?:-|–|\\.\\.|to)\\s*1\\b|(?<![\\w'’])(?:${UNIT_WORDS.join('|')})(?![\\w'’])|\\d\\s*s\\b)`,
  'i',
)
const NAME_UNIT_RE = /(?:Px|Pt|Emu|Twips|Db|Ms|Sec|Seconds|Pct|Percent|Deg|Hz|Bpm|Cents|Semitones|Index|Count)$/

/** a range in words: 0-1, 1..16, 2 to 8, ≥ 0, at least, up to, any … */
const RANGE_RE =
  /(?:-?\d+(?:\.\d+)?\s*(?:-|–|\.\.|to)\s*[-+]?\d|[≥≤<>]=?\s*-?\d|\bat (?:least|most)\b|\bup to\b|\bor (?:more|less|above|below)\b|\bany\b|\bpositive\b|\bnegative\b|\bnon-negative\b|\bmax(?:imum)?\s+-?\d|\bmin(?:imum)?\s+-?\d|\b[01]-based\b)/i

const SAFE = Number.MAX_SAFE_INTEGER
const isBound = (v: unknown) => typeof v === 'number' && Math.abs(v) < SAFE

function types(s: JsonSchema): string[] {
  return Array.isArray(s.type) ? s.type : s.type ? [s.type] : []
}
const isNumType = (s: JsonSchema) => types(s).some((t) => t === 'number' || t === 'integer')
const variantsOf = (s: JsonSchema) => s.anyOf ?? s.oneOf ?? []

/** a numeric enum/const or a union of only numeric consts: the values are the range and the unit */
function isEnumerated(s: JsonSchema): boolean {
  if (s.const !== undefined || s.enum) return true
  const v = variantsOf(s)
  return v.length > 0 && v.every((x) => x.const !== undefined || x.enum !== undefined)
}

export interface Offender {
  domain: string
  op: string
  path: string
  missing: ('unit' | 'range')[]
  description?: string
}

/** Field path → reason; the allowlist file's entries (`<domain>/<op>/<path>`). */
export type Allowlist = Record<string, string>

function checkNumeric(
  s: JsonSchema,
  key: string,
  where: { domain: string; op: string; path: string },
  out: Offender[],
  allow: Allowlist,
): void {
  if (allow[`${where.domain}/${where.op}/${where.path}`]) return
  const numBranches = [s, ...variantsOf(s)].filter(isNumType)
  if (numBranches.length === 0 || isEnumerated(s)) return
  const description = [
    ...new Set([s.description, ...numBranches.map((b) => b.description)].filter(Boolean)),
  ].join(' ')
  const unit = UNIT_RE.test(description) || NAME_UNIT_RE.test(key)
  const range =
    numBranches.some(
      (b) =>
        isBound(b.minimum) ||
        isBound(b.maximum) ||
        isBound(b.exclusiveMinimum) ||
        isBound(b.exclusiveMaximum),
    ) || RANGE_RE.test(description)
  const missing: Offender['missing'] = []
  if (!unit) missing.push('unit')
  if (!range) missing.push('range')
  if (missing.length)
    out.push({ ...where, missing, ...(description ? { description } : {}) })
}

/** Every numeric field of a schema, nested objects, array items and union variants included. */
export function walkSchema(
  schema: JsonSchema,
  where: { domain: string; op: string },
  allow: Allowlist,
  out: Offender[],
  path = '',
): void {
  for (const [key, value] of Object.entries(schema.properties ?? {})) {
    if (key === 'op') continue
    const p = path ? `${path}.${key}` : key
    visit(value, key, p)
  }
  function visit(value: JsonSchema, key: string, p: string): void {
    checkNumeric(value, key, { ...where, path: p }, out, allow)
    if (value.properties) walkSchema(value, where, allow, out, p)
    if (value.items) visit(value.items, key, `${p}[]`)
    const add = value.additionalProperties
    if (add && typeof add === 'object') visit(add as JsonSchema, key, `${p}.*`)
    for (const v of variantsOf(value)) {
      if (v.properties) walkSchema(v, where, allow, out, p)
      if (v.items) visit(v.items, key, `${p}[]`)
    }
  }
}

/**
 * Signature-only entries (the docs block ops): each `name?: annotation` field. A numeric
 * annotation (n, number, integer, twips, pt, px, a digit range) must give a unit and a range;
 * a field without an annotation must be listed as untyped-ok in the allowlist (`*\/untyped/<name>`).
 */
export function walkSignature(entry: OpEntry, domain: string, allow: Allowlist, out: Offender[]) {
  for (const field of signatureFields(entry.signature)) {
    const { name, annotation } = field
    if (name === 'target') continue
    if (allow[`${domain}/${entry.op}/${name}`]) continue
    if (annotation === undefined) {
      if (!allow[`${domain}/untyped/${name}`])
        out.push({ domain, op: entry.op, path: name, missing: ['unit', 'range'] })
      continue
    }
    if (!/\bn\b|number|integer|twips|\bpt\b|\bpx\b|\d/.test(annotation)) continue
    const missing: Offender['missing'] = []
    if (!UNIT_RE.test(annotation) && !NAME_UNIT_RE.test(name)) missing.push('unit')
    if (!RANGE_RE.test(annotation)) missing.push('range')
    if (missing.length) out.push({ domain, op: entry.op, path: name, missing, description: annotation })
  }
}

/** `{ a, b?: x|y, c?: { d, e } }` → the top-level and nested names with their annotation */
export function signatureFields(signature: string): { name: string; annotation?: string }[] {
  const body = signature.trim().replace(/^\{/, '').replace(/\}\s*$/, '')
  const out: { name: string; annotation?: string }[] = []
  // split on top-level commas
  let depth = 0
  let part = ''
  const parts: string[] = []
  for (const ch of body) {
    if ('{[('.includes(ch)) depth++
    if ('}])'.includes(ch)) depth--
    if (ch === ',' && depth === 0) {
      parts.push(part)
      part = ''
    } else part += ch
  }
  if (part.trim()) parts.push(part)
  for (const raw of parts) {
    const m = /^\s*([A-Za-z_][\w]*)\??\s*(?::\s*([\s\S]*))?$/.exec(raw)
    if (!m) continue
    const [, name, annotation] = m
    const nested = annotation?.trim().match(/^\{([\s\S]*)\}(\|null)?$/)
    if (nested) {
      for (const f of signatureFields(`{${nested[1]}}`)) out.push({ ...f, name: `${name}.${f.name}` })
      continue
    }
    out.push(annotation === undefined ? { name: name! } : { name: name!, annotation: annotation.trim() })
  }
  return out
}

/**
 * Slides: the pptx-ops markdown tables (`| Field | Type | Notes |`). A row whose type is numeric
 * (number, integer, EMU, ms, a digit range) must give a unit and a range in its type or notes.
 */
export function walkMarkdownTable(entry: OpEntry, domain: string, allow: Allowlist, out: Offender[]) {
  for (const line of (entry.doc ?? '').split('\n')) {
    const m = /^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|/.exec(line)
    if (!m || /^-+$/.test(m[1]!) || m[1] === 'Field') continue
    const [, field, rawType, notes] = m
    const type = rawType!.replace(/`"[^`]*"`/g, '')
    if (!/number|integer|\bEMU\b|\bms\b|\d\s*\.\.\s*\d/i.test(type!)) continue
    if (/^`?\{/.test(type!) || /^array of `\{/.test(type!)) continue // object types: their own rows
    const name = field!.replace(/`/g, '')
    if (allow[`${domain}/${entry.op}/${name}`]) continue
    const text = `${type} ${notes}`
    const missing: Offender['missing'] = []
    if (!UNIT_RE.test(text) && !NAME_UNIT_RE.test(name.split(/[,.\s[\]]+/).filter(Boolean).at(-1)!))
      missing.push('unit')
    if (!RANGE_RE.test(text)) missing.push('range')
    if (missing.length) out.push({ domain, op: entry.op, path: name, missing, description: text })
  }
}

export function catalogOffenders(catalog: OpCatalog, allow: Allowlist): Offender[] {
  const out: Offender[] = []
  for (const entry of catalog.ops) {
    if (entry.available === false) continue
    const where = { domain: catalog.domain, op: entry.op }
    if (entry.schema) walkSchema(entry.schema, where, allow, out)
    else if (entry.doc) walkMarkdownTable(entry, catalog.domain, allow, out)
    else walkSignature(entry, catalog.domain, allow, out)
  }
  return out
}

/** One line per offender, grouped by domain, saying what to add and where. */
export function offenderReport(offenders: Offender[]): string {
  const byDomain = new Map<string, Offender[]>()
  for (const o of offenders) byDomain.set(o.domain, [...(byDomain.get(o.domain) ?? []), o])
  const lines = [
    `${offenders.length} numeric op fields do not say their unit and range. Add .describe('<unit>, <range>, default <d>') and .min()/.max() (or the JSON schema's description/minimum/maximum) to each:`,
  ]
  for (const [domain, list] of byDomain) {
    lines.push(`${domain} (${list.length}):`)
    for (const o of list)
      lines.push(
        `  ${o.op}.${o.path}: missing ${o.missing.join(' and ')}${o.description ? ` (now: "${o.description.slice(0, 80)}")` : ''}`,
      )
  }
  return lines.join('\n')
}
