// SPDX-License-Identifier: Apache-2.0
/**
 * Strict fields (docs/spec/editors/design.md, The .glad file, Strict fields; owner decision,
 * 2026-11-24): a document, page or element holds only the fields its schema knows
 * (glad-fields.ts, made from the model's types; schema 4 has no `fonts`), and anything else
 * only inside its `extensions` object, kept verbatim. A new field always comes with a new
 * schema.
 */
import { ELEMENT_FIELDS, PAGE_FIELDS } from './glad-fields'
import { docFieldsOf, GLAD_SCHEMAS, GLAD_SCHEMA_VERSION, type GladSchema } from './glad-schema'

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

const DOC = new Map(GLAD_SCHEMAS.map((schema) => [schema, new Set(docFieldsOf(schema))]))
const PAGE = new Set(PAGE_FIELDS)
const ELEMENT = new Map(Object.entries(ELEMENT_FIELDS).map(([type, keys]) => [type, new Set(keys)]))

/** the first field of `value` not in `known`, as a path; a malformed `extensions` too */
function stray(value: Json, known: Set<string> | undefined, path: string): string | undefined {
  if (!known) return undefined // an unknown element type is refused as such
  if (value.extensions !== undefined && !isObject(value.extensions))
    return `${path}extensions (not a JSON object)`
  const key = Object.keys(value).find((k) => !known.has(k))
  return key === undefined ? undefined : `${path}${key}`
}

function inElements(list: unknown, path: string, depth = 0): string | undefined {
  if (!Array.isArray(list) || depth > 64) return undefined
  for (const [n, el] of list.entries()) {
    if (!isObject(el)) continue
    const at = `${path}[${n}]`
    const found =
      stray(el, ELEMENT.get(el.type as string), `${at}.`) ??
      inElements(el.children, `${at}.children`, depth + 1)
    if (found) return found
  }
  return undefined
}

const inPage = (page: unknown, path: string) =>
  isObject(page)
    ? (stray(page, PAGE, `${path}.`) ?? inElements(page.elements, `${path}.elements`))
    : undefined

/** The path of the first field a document of `schema` may not have, else undefined. */
export function strayField(
  doc: Json,
  schema: GladSchema = GLAD_SCHEMA_VERSION,
): string | undefined {
  const masters = Array.isArray(doc.masters) ? doc.masters : []
  return (
    stray(doc, DOC.get(schema), '') ??
    (Array.isArray(doc.pages) ? doc.pages : []).reduce<string | undefined>(
      (found, page, n) => found ?? inPage(page, `pages[${n}]`),
      undefined,
    ) ??
    masters.reduce<string | undefined>(
      (found, master, n) =>
        found ?? (isObject(master) ? inPage(master.page, `masters[${n}].page`) : undefined),
      undefined,
    )
  )
}

/**
 * Refuse a document this version must not open: a newer schema whole, never opened with its
 * new fields dropped (forward safety), another schema, and a field its schema does not know.
 */
export function checkSchemaAndFields(d: Json, fail: (reason: string) => never): void {
  if (typeof d.schema === 'number' && d.schema > GLAD_SCHEMA_VERSION)
    throw new Error(
      `This design was made with a newer GladOffice (file schema ${d.schema}; this version reads ${GLAD_SCHEMA_VERSION}). Update GladOffice to open it.`,
    )
  if (!(GLAD_SCHEMAS as readonly unknown[]).includes(d.schema))
    fail(`schema is not ${GLAD_SCHEMAS.join(' or ')}`)
  const field = strayField(d, d.schema as GladSchema)
  if (field) fail(`unknown field ${field}; another tool's data belongs in "extensions"`)
}
