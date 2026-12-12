// SPDX-License-Identifier: Apache-2.0
/**
 * Strict fields (docs/spec/editors/design.md, The .glad file, Strict fields; owner decision,
 * 2026-11-24): a document, page or element holds only the fields the model knows
 * (glad-fields.ts, made from the model's types), and anything else only inside its
 * `extensions` object, kept verbatim. This checks the document as the model holds it, after
 * the package reader assembled its pages and lifted the `app` fields (glad-files.ts). A file
 * of a newer minor version has the fields this version does not know dropped instead
 * (docs/format/README.md, Versions and extensions).
 */
import { DOC_FIELDS, ELEMENT_FIELDS, PAGE_FIELDS } from './glad-fields'
import { MAX_GROUP_DEPTH } from '../utils/group-depth'
import { model3dProblem } from '../model3d/glad'
import { codeProblem } from '../code/glad'
import { FORM_CONTROLS } from '../types'
import { CHART_TYPES } from '../chart/data'
import { NewerFormatError } from '@gladoffice/platform/newer-format'
import {
  GLAD_FORMAT,
  GLAD_SCHEMA_VERSION,
  GLAD_EMBED_KINDS,
  GLAD_MEDIA_KINDS,
  GLAD_MEDIA_SRC,
} from './glad-schema'

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

// `format` is checked and dropped by checkSchemaAndFields; the editor's in-memory edit stamps
// are not fields of the format, ignored when a model's own JSON
// has them (docs/spec/editors/design.md, No save times); the reader sets them to 0
const DOC = new Set([...DOC_FIELDS, 'format', 'createdAt', 'updatedAt'])
const PAGE = new Set(PAGE_FIELDS)
const ELEMENT = new Map(Object.entries(ELEMENT_FIELDS).map(([type, keys]) => [type, new Set(keys)]))

/** A field a level may not have: its holder, its key and its path. */
interface Stray {
  holder: Json
  key: string
  path: string
}

/** every field of `value` not in `known`, with its path; a malformed `extensions` too */
function* strays(value: Json, known: Set<string> | undefined, path: string): Generator<Stray> {
  if (!known) return // the fields of a later element type are opaque
  for (const key of Object.keys(value))
    if (!known.has(key) || (key === 'extensions' && !isObject(value.extensions)))
      yield {
        holder: value,
        key,
        path: `${path}${key}${known.has(key) ? ' (not a JSON object)' : ''}`,
      }
}

function* inElements(list: unknown, path: string, depth = 0): Generator<Stray> {
  if (!Array.isArray(list) || depth > 64) return
  for (const [n, el] of list.entries()) {
    if (!isObject(el)) continue
    const at = `${path}[${n}]`
    yield* strays(el, ELEMENT.get(el.type as string), `${at}.`)
    if (el.type === 'group') yield* inElements(el.children, `${at}.children`, depth + 1)
  }
}

function* inPage(page: unknown, path: string): Generator<Stray> {
  if (!isObject(page)) return
  yield* strays(page, PAGE, `${path}.`)
  yield* inElements(page.elements, `${path}.elements`)
}

function* allStrays(doc: Json): Generator<Stray> {
  yield* strays(doc, DOC, '')
  for (const [n, page] of (Array.isArray(doc.pages) ? doc.pages : []).entries())
    yield* inPage(page, `pages[${n}]`)
  for (const [n, master] of (Array.isArray(doc.masters) ? doc.masters : []).entries())
    if (isObject(master)) yield* inPage(master.page, `masters[${n}].page`)
}

/** The path of the first field the model may not have, else undefined. */
export function strayField(doc: Json): string | undefined {
  for (const found of allStrays(doc)) return found.path
  return undefined
}

/** Drop every field the model may not have (a newer minor's); returns their paths. */
export function dropStrays(doc: Json): string[] {
  const found = [...allStrays(doc)]
  for (const { holder, key } of found) delete holder[key]
  return found.map(({ path }) => path)
}

/**
 * Refuse a document this version must not open: another schema than its own (a newer one
 * with the update sentence: never opened with its new fields dropped), and a field the model
 * does not know. `where` names a path for the person (the package names a page's file).
 */
export function checkSchemaAndFields(
  d: Json,
  fail: (reason: string) => never,
  where: (path: string) => string = (path) => path,
): void {
  if (typeof d.schema === 'number' && d.schema > GLAD_SCHEMA_VERSION)
    throw new NewerFormatError({
      format: GLAD_FORMAT,
      fileSchema: d.schema,
      appSchema: GLAD_SCHEMA_VERSION,
    })
  if (d.schema !== GLAD_SCHEMA_VERSION) fail(`schema is not ${GLAD_SCHEMA_VERSION}`)
  // the kind string, checked and not kept (absent in a file from before Alpha)
  if (d.format !== undefined && d.format !== GLAD_FORMAT) fail(`format is not "${GLAD_FORMAT}"`)
  delete d.format
  const field = strayField(d)
  if (field) fail(`unknown field ${where(field)}; another tool's data belongs in "extensions"`)
}

// the reader's gate, which the published JSON Schema is made from (glad-schema.ts)
const CHART_TYPE_SET = new Set<string>(CHART_TYPES)
const MEDIA_KINDS = new Set<unknown>(GLAD_MEDIA_KINDS)
const EMBED_KINDS = new Set<unknown>(GLAD_EMBED_KINDS)
const FORM_KINDS = new Set<unknown>(FORM_CONTROLS)

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

/** What makes an element unreadable, in words for the person opening the file; null when it reads. */
export function elementProblem(el: unknown, depth = 0): string | null {
  if (typeof el !== 'object' || el === null) return 'is not an object'
  const e = el as Record<string, unknown>
  if (typeof e.type !== 'string') return 'has no known type'
  if (
    !isFiniteNumber(e.x) ||
    !isFiniteNumber(e.y) ||
    !isFiniteNumber(e.width) ||
    !isFiniteNumber(e.height)
  ) {
    return 'has no position or size'
  }
  if (e.type === 'group') {
    // deeper nesting is refused before anything recurses into it (a stack overflow)
    if (depth >= MAX_GROUP_DEPTH) return `nests groups more than ${MAX_GROUP_DEPTH} deep`
    if (!Array.isArray(e.children)) return 'has no children'
    for (const child of e.children) {
      const problem = elementProblem(child, depth + 1)
      if (problem) return `holds an element that ${problem}`
    }
    return null
  }
  if (e.type === 'table')
    return Array.isArray(e.columns) &&
      e.columns.length > 0 &&
      e.columns.every((w) => isFiniteNumber(w) && w > 0) &&
      Array.isArray(e.rows) &&
      e.rows.length > 0 &&
      e.rows.every((r) => isFiniteNumber((r as { height?: unknown })?.height))
      ? null
      : 'has no readable columns and rows'
  if (e.type === 'media') {
    if (!MEDIA_KINDS.has(e.kind)) return 'has no known kind'
    if (typeof e.src !== 'string' || !GLAD_MEDIA_SRC.test(e.src))
      return 'plays from outside the file; a design file carries its own video and audio and never loads a remote address'
    return typeof e.mimeType === 'string' ? null : 'has no media type'
  }
  if (e.type === 'embed') {
    if (!EMBED_KINDS.has(e.kind)) return 'has no known kind'
    return typeof e.code === 'string' ? null : 'has no embed code'
  }
  if (e.type === 'model3d') return model3dProblem(e)
  if (e.type === 'code') return codeProblem(e)
  if (e.type === 'form')
    return FORM_KINDS.has(e.control) && typeof e.label === 'string'
      ? null
      : 'is not a known form control with a label'
  if (e.type === 'chart') {
    const c = e.chart as Record<string, unknown> | undefined
    return !!c &&
      typeof c === 'object' &&
      CHART_TYPE_SET.has(c.type as string) &&
      Array.isArray(c.categories) &&
      Array.isArray(c.series) &&
      c.series.length > 0
      ? null
      : 'has no readable chart data'
  }
  return null
}
