// SPDX-License-Identifier: Apache-2.0
/**
 * The defaults of a `.glad` file (docs/spec/editors/design.md, The .glad file): one table,
 * read by the writer, which leaves out a field equal to its default, and by the reader,
 * which fills a missing one back and resets a malformed one to it.
 */
import { NEUTRAL_FILTERS } from '../types-image'

import { ELEMENT_FIELDS } from './glad-fields'
import { openUnknown, saveUnknown } from './glad-unknown'
import type { UnknownElement } from '../types-unknown'

const TEXT_STYLE = {
  fontFamily: 'Inter',
  fontSize: 24,
  fontWeight: 400,
  align: 'left',
  lineHeight: 1.25,
  letterSpacing: 0,
  color: '#000000',
} as const

/** Every element's defaults, then each type's required fields that have one. */
export const GLAD_DEFAULTS = {
  page: { background: '#ffffff' },
  element: { rotation: 0, opacity: 1 },
  text: {
    text: '',
    ...TEXT_STYLE,
    italic: false,
    underline: false,
    strike: false,
  },
  table: { ...TEXT_STYLE, padding: 10, borderColor: '#9aa1ad', borderWidth: 1 },
  image: {
    src: '',
    cropX: 0.5,
    cropY: 0.5,
    cropScale: 1,
    radius: 0,
    flipH: false,
    flipV: false,
    filters: NEUTRAL_FILTERS,
  },
  shape: { shapeId: 'rect', fill: 'transparent', strokeWidth: 0 },
  line: {
    stroke: '#1f232d',
    strokeWidth: 3,
    strokeStyle: 'solid',
    startCap: 'none',
    endCap: 'none',
  },
} as const

type Json = Record<string, unknown>
type Defaults = Readonly<Record<string, unknown>>

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null

/** the defaults of an element of this type (every element's, and its type's) */
function elementDefaults(type: unknown): Defaults {
  const own = (GLAD_DEFAULTS as Record<string, Defaults>)[type as string]
  return own && type !== 'page' && type !== 'element'
    ? { ...GLAD_DEFAULTS.element, ...own }
    : GLAD_DEFAULTS.element
}

/** a default's own copy: a filled-in object is never shared between elements */
const copy = (v: unknown): unknown => (isObject(v) ? structuredClone(v) : v)

export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) => key in b && sameJson(a[key], b[key]))
}

/** The pages whose elements a document holds: its pages and its masters' pages. */
function pagesOf(doc: Json): Json[] {
  const pages = Array.isArray(doc.pages) ? doc.pages : []
  const masters = Array.isArray(doc.masters) ? doc.masters : []
  return [...pages, ...masters.map((m) => (isObject(m) ? m.page : undefined))].filter(isObject)
}

function stripElement(el: unknown): unknown {
  if (!isObject(el)) return el
  if (el.type === 'unknown') return saveUnknown(el as unknown as UnknownElement)
  const out: Json = { ...el }
  for (const [key, value] of Object.entries(elementDefaults(el.type)))
    if (sameJson(out[key], value)) delete out[key]
  if (Array.isArray(el.children)) out.children = el.children.map(stripElement)
  return out
}

function stripPage(page: Json): Json {
  const out: Json = { ...page }
  if (sameJson(out.background, GLAD_DEFAULTS.page.background)) delete out.background
  if (Array.isArray(page.elements)) out.elements = page.elements.map(stripElement)
  return out
}

/** A copy of the document without the fields equal to their default; the document is not changed. */
export function omitDefaults<T extends object>(doc: T): T {
  const d = doc as unknown as Json
  const out: Json = { ...d }
  if (Array.isArray(d.pages)) out.pages = d.pages.map((p) => (isObject(p) ? stripPage(p) : p))
  if (Array.isArray(d.masters))
    out.masters = d.masters.map((m) =>
      isObject(m) && isObject(m.page) ? { ...m, page: stripPage(m.page) } : m,
    )
  return out as T
}

function fillElement(el: unknown, depth: number): unknown {
  // the reader refuses deeper groups before it recurses (gladoffice-file.ts)
  if (!isObject(el) || depth > 64) return el
  if (typeof el.type === 'string' && !Object.hasOwn(ELEMENT_FIELDS, el.type)) return openUnknown(el)
  for (const [key, value] of Object.entries(elementDefaults(el.type)))
    if (el[key] === undefined) el[key] = copy(value)
  if (el.type === 'group' && Array.isArray(el.children))
    el.children = el.children.map((child) => fillElement(child, depth + 1))
  return el
}

/** Fill every missing field that has a default back into a parsed document, in place. */
export function fillDefaults(doc: Json): void {
  for (const page of pagesOf(doc)) {
    if (page.background === undefined) page.background = GLAD_DEFAULTS.page.background
    if (Array.isArray(page.elements)) page.elements = page.elements.map((el) => fillElement(el, 0))
  }
}

/** A field's default for an element of `type` (the reader's reset of a malformed value). */
export function defaultOf(type: string, key: string): unknown {
  return copy(elementDefaults(type)[key])
}
