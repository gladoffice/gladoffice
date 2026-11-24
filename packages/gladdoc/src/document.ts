// SPDX-License-Identifier: Apache-2.0
// document.json: the envelope of a .gladdoc (docs/format/gladdoc.md, document.json). Strict:
// an unknown field is refused with its path, a newer schema is refused; `extensions` is kept
// verbatim.
import { GladdocError } from './errors'

export const GLADDOC_SCHEMA = 1

export type PartKind = 'text' | 'set' | 'xml' | 'derived'
export interface PartRoot {
  name: string
  attrs: [string, string][]
}
export interface PartMeta {
  /** the package part, e.g. `word/document.xml` */
  part: string
  kind: PartKind
  /** text and xml: the entry that holds it */
  file?: string
  /** set: the folder of its entity files */
  dir?: string
  /** xml (styles, numbering): the folder whose entries are its entities */
  entities?: string
  /** text, set and derived: the root element and its namespace declarations */
  root?: PartRoot
  /** set: the part is not in the package while the folder is empty */
  absent?: boolean
  /** derived: how it is made */
  rule?: 'commentsExtended'
}
export interface GladdocDocument {
  format: 'gladdoc'
  schema: number
  name?: string
  wrap?: boolean
  parts: PartMeta[]
  relTypes?: Record<string, string>
  extensions?: Record<string, unknown>
}

/** the fields of document.json, in the order the writer emits them */
export const DOCUMENT_FIELDS = [
  'format',
  'schema',
  'name',
  'wrap',
  'parts',
  'relTypes',
  'extensions',
] as const
/** the fields of an entry of `parts` */
export const PART_FIELDS = [
  'part',
  'kind',
  'file',
  'dir',
  'entities',
  'root',
  'absent',
  'rule',
] as const
const REQUIRED: Record<PartKind, readonly string[]> = {
  text: ['file', 'root'],
  set: ['dir', 'root'],
  xml: ['file'],
  derived: ['rule', 'root'],
}

const PATH = 'document.json'
const fail = (code: 'field' | 'schema', msg: string): never => {
  throw new GladdocError(code, msg, PATH)
}
const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)
/** an entry path: relative, no `..`, no empty segment */
export const safePath = (p: string): boolean =>
  !!p &&
  !p.startsWith('/') &&
  !p.includes('\\') &&
  p.split('/').every((s) => s && s !== '.' && s !== '..')

/** Parse and check document.json. */
export function readDocumentJson(text: string): GladdocDocument {
  let v: unknown
  try {
    v = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    return fail('field', `not JSON (${(error as Error).message})`)
  }
  if (!isObj(v)) return fail('field', 'not a JSON object')
  if (v.format !== 'gladdoc') fail('field', 'format is not "gladdoc"')
  if (typeof v.schema !== 'number') fail('field', 'schema is not a number')
  if ((v.schema as number) > GLADDOC_SCHEMA)
    fail(
      'schema',
      `this document was made with a newer GladOffice (schema ${v.schema}; this version reads ${GLADDOC_SCHEMA})`,
    )
  if (v.schema !== GLADDOC_SCHEMA) fail('schema', `schema is not ${GLADDOC_SCHEMA}`)
  for (const k of Object.keys(v))
    if (!(DOCUMENT_FIELDS as readonly string[]).includes(k)) fail('field', `unknown field "${k}"`)
  if (v.name !== undefined && typeof v.name !== 'string') fail('field', 'name is not a string')
  if (v.wrap !== undefined && typeof v.wrap !== 'boolean')
    fail('field', 'wrap is not true or false')
  if (v.extensions !== undefined && !isObj(v.extensions))
    fail('field', 'extensions is not an object')
  if (v.relTypes !== undefined) {
    if (!isObj(v.relTypes)) fail('field', 'relTypes is not an object')
    for (const [k, t] of Object.entries(v.relTypes as object))
      if (typeof t !== 'string') fail('field', `relTypes.${k} is not a string`)
  }
  if (!Array.isArray(v.parts)) return fail('field', 'parts is not an array')
  v.parts.forEach((p: unknown, i: number) => checkPart(p, `parts[${i}]`))
  return v as unknown as GladdocDocument
}

function checkPart(p: unknown, at: string): void {
  if (!isObj(p)) return fail('field', `${at} is not an object`)
  for (const k of Object.keys(p))
    if (!(PART_FIELDS as readonly string[]).includes(k)) fail('field', `unknown field "${at}.${k}"`)
  if (typeof p.part !== 'string' || !safePath(p.part))
    fail('field', `${at}.part is not a part name`)
  const kind = p.kind as PartKind
  const req = REQUIRED[kind]
  if (!req) return fail('field', `${at}.kind is not text, set, xml or derived`)
  for (const k of req) if (p[k] === undefined) fail('field', `${at}.${k} is missing`)
  for (const k of ['file', 'dir', 'entities'] as const)
    if (p[k] !== undefined && (typeof p[k] !== 'string' || !safePath(p[k] as string)))
      fail('field', `${at}.${k} is not an entry path`)
  if (p.absent !== undefined && typeof p.absent !== 'boolean')
    fail('field', `${at}.absent is not true or false`)
  if (p.rule !== undefined && p.rule !== 'commentsExtended')
    fail('field', `${at}.rule is not "commentsExtended"`)
  if (p.root !== undefined) {
    const r = p.root
    const ok =
      isObj(r) &&
      typeof r.name === 'string' &&
      Array.isArray(r.attrs) &&
      Object.keys(r).every((k) => k === 'name' || k === 'attrs') &&
      r.attrs.every(
        (a: unknown) => Array.isArray(a) && a.length === 2 && a.every((x) => typeof x === 'string'),
      )
    if (!ok) fail('field', `${at}.root is not {name, attrs: [[name, value], …]}`)
  }
}

/**
 * Pretty JSON for git: two-space indent, one array element per line (an array of scalars or
 * of small scalar arrays stays one element per line), keys in the given order.
 */
export function stableJson(v: unknown, ind = ''): string {
  const next = ind + '  '
  if (Array.isArray(v)) {
    if (!v.length) return '[]'
    if (v.every((x) => !x || typeof x !== 'object'))
      return '[' + v.map((x) => JSON.stringify(x)).join(', ') + ']'
    return '[\n' + v.map((x) => next + stableJson(x, next)).join(',\n') + '\n' + ind + ']'
  }
  if (isObj(v)) {
    const ks = Object.keys(v).filter((k) => v[k] !== undefined)
    if (!ks.length) return '{}'
    return (
      '{\n' +
      ks.map((k) => `${next}${JSON.stringify(k)}: ${stableJson(v[k], next)}`).join(',\n') +
      '\n' +
      ind +
      '}'
    )
  }
  return JSON.stringify(v)
}
