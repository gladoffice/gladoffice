// SPDX-License-Identifier: Apache-2.0
// document.json: the envelope of a .gladdoc (docs/format/gladdoc.md, document.json). Strict:
// an unknown field is refused with its path, a newer schema is refused, a newer minor of the
// same schema opens with the fields it does not know ignored (`@gladoffice/gladformat`'s
// version rule); `extensions` is kept verbatim; `info` is the common metadata.
import { isObj, readInfoBlock, readVersion, safePath } from '@gladoffice/gladformat'
import type { Metadata } from '@gladoffice/gladformat/metadata'
import { GladdocError } from './errors'
import {
  DOCUMENT_FIELDS,
  GLADDOC_MINOR,
  GLADDOC_SCHEMA,
  PART_FIELDS,
  PART_KINDS,
  PART_RULES,
} from './fields'

export { DOCUMENT_FIELDS, GLADDOC_MINOR, GLADDOC_SCHEMA, PART_FIELDS }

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
  /** the additions within `schema` the file uses; absent is 0 */
  minor?: number
  name?: string
  /** the common metadata (docs/format/gladdoc.md, Info); minor 1 */
  info?: Metadata
  wrap?: boolean
  parts: PartMeta[]
  relTypes?: Record<string, string>
  extensions?: Record<string, unknown>
}

const PATH = 'document.json'
const fail = (code: 'field' | 'schema', msg: string): never => {
  throw new GladdocError(code, msg, PATH)
}

/** Whether a document is of a newer minor than this reader's: it opens read-only. */
export const isNewerMinor = (doc: GladdocDocument): boolean => (doc.minor ?? 0) > GLADDOC_MINOR

/**
 * Parse and check document.json. A file of a newer minor opens with the fields this reader
 * does not know left out (of the envelope and of each part); at its own minor or lower an
 * unknown field is an error with its path.
 */
export function readDocumentJson(text: string): GladdocDocument {
  let v: unknown
  try {
    v = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    return fail('field', `not JSON (${(error as Error).message})`)
  }
  if (!isObj(v)) return fail('field', 'not a JSON object')
  if (v.format !== 'gladdoc') fail('field', 'format is not "gladdoc"')
  const newer = readVersion(
    v,
    { format: 'gladdoc', schema: GLADDOC_SCHEMA, minor: GLADDOC_MINOR },
    fail,
  )
  for (const k of Object.keys(v))
    if (!(DOCUMENT_FIELDS as readonly string[]).includes(k)) {
      if (!newer) fail('field', `unknown field "${k}"`)
      delete v[k]
    }
  if (v.name !== undefined && typeof v.name !== 'string') fail('field', 'name is not a string')
  const info = readInfoBlock(v.info, newer, (message) => fail('field', message))
  if (info) v.info = info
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
  v.parts.forEach((p: unknown, i: number) => checkPart(p, `parts[${i}]`, newer))
  return v as unknown as GladdocDocument
}

function checkPart(p: unknown, at: string, newer: boolean): void {
  if (!isObj(p)) return fail('field', `${at} is not an object`)
  for (const k of Object.keys(p))
    if (!(PART_FIELDS as readonly string[]).includes(k)) {
      if (!newer) fail('field', `unknown field "${at}.${k}"`)
      delete p[k]
    }
  if (typeof p.part !== 'string' || !safePath(p.part))
    fail('field', `${at}.part is not a part name`)
  const req = Object.hasOwn(PART_KINDS, p.kind as string)
    ? PART_KINDS[p.kind as PartKind]
    : undefined
  if (!req) return fail('field', `${at}.kind is not text, set, xml or derived`)
  for (const k of req) if (p[k] === undefined) fail('field', `${at}.${k} is missing`)
  for (const k of ['file', 'dir', 'entities'] as const)
    if (p[k] !== undefined && (typeof p[k] !== 'string' || !safePath(p[k] as string)))
      fail('field', `${at}.${k} is not an entry path`)
  if (p.absent !== undefined && typeof p.absent !== 'boolean')
    fail('field', `${at}.absent is not true or false`)
  if (p.rule !== undefined && !(PART_RULES as readonly unknown[]).includes(p.rule))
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
