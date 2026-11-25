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
import { GLAD_SCHEMA_VERSION } from './glad-schema'

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

const DOC = new Set(DOC_FIELDS)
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
  if (!known) return // an unknown element type is refused as such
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
    yield* inElements(el.children, `${at}.children`, depth + 1)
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
    throw new Error(
      `This design was made with a newer GladOffice (file schema ${d.schema}; this version reads ${GLAD_SCHEMA_VERSION}). Update GladOffice to open it.`,
    )
  if (d.schema !== GLAD_SCHEMA_VERSION) fail(`schema is not ${GLAD_SCHEMA_VERSION}`)
  const field = strayField(d)
  if (field) fail(`unknown field ${where(field)}; another tool's data belongs in "extensions"`)
}
