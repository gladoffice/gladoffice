// SPDX-License-Identifier: Apache-2.0
/**
 * The JSON files of a `.glad` package (docs/spec/editors/design.md, The .glad file, schema
 * 6): `document.json` holds the document's own fields and the order of its pages, a list of
 * page file names; each page is a file of its own, `pages/<name>.json`, so moving a page
 * changes a line or two and editing a page touches only its file. GladOffice's own
 * bookkeeping (template and style semantics, the user's own-property marks, library
 * provenance, editor settings) sits in an `app` object at each level, apart from the core
 * fields. The model in memory keeps one object with every page inline and those fields
 * flat; only the file boundary changes. A file of a newer minor version opens with the
 * fields this version does not know dropped (docs/format/README.md, Versions and extensions).
 */
import { isOpaque, opaqueElement } from './glad-unknown'
import { fnv1a } from '../animation/random'
import { ELEMENT_FIELDS } from './glad-fields'
import { formatGladJson } from './glad-json'
import { APP_FIELDS, GLAD_FORMAT, GLAD_MINOR, GLAD_SCHEMA_VERSION, PAGE_NAME } from './glad-schema'
import { NewerFormatError } from '@gladoffice/platform/newer-format'

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

const APP_DOC = new Set<string>(APP_FIELDS.doc)
const APP_PAGE = new Set<string>(APP_FIELDS.page)
/** an element type's `app` fields: the shared list, as far as the type has each */
const APP_ELEMENT = new Map(
  Object.entries(ELEMENT_FIELDS).map(([type, fields]) => [
    type,
    new Set(APP_FIELDS.element.filter((key) => fields.includes(key))),
  ]),
)

export const pagePath = (name: string) => `pages/${name}.json`

/**
 * The file names of pages with these ids, in order: a page's id when it is a fit name that no
 * earlier page took (ignoring case, for the file systems that do), else `page-` and a hash of
 * the id, so the name stays with the page wherever it moves.
 */
export function pageNames(ids: readonly unknown[]): string[] {
  const used = new Set<string>()
  return ids.map((id) => {
    const fit = typeof id === 'string' && PAGE_NAME.test(id) && !used.has(id.toLowerCase())
    const base = fit ? id : `page-${fnv1a(String(id)).toString(16).padStart(8, '0')}`
    let name = base
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base}-${n}`
    used.add(name.toLowerCase())
    return name
  })
}

/** `value`'s `app` fields moved into its `app` object (none: no `app`), as a new object */
function nest(value: Json, app: ReadonlySet<string> | undefined): Json {
  const out: Json = {}
  const own: Json = {}
  for (const [key, item] of Object.entries(value))
    if (app?.has(key)) own[key] = item
    else out[key] = item
  if (Object.keys(own).length) out.app = own
  return out
}

const nestElement = (el: unknown, depth = 0): unknown => {
  if (!isObject(el) || depth > 64 || !APP_ELEMENT.has(el.type as string)) return el
  const out = nest(el, APP_ELEMENT.get(el.type as string))
  if (Array.isArray(el.children)) out.children = el.children.map((c) => nestElement(c, depth + 1))
  return out
}

/** a fly-through's decorations, their elements nested like a page's (canvas decorations) */
const nestFlyThrough = (fly: unknown): unknown =>
  isObject(fly) && Array.isArray(fly.decorations)
    ? {
        ...fly,
        decorations: fly.decorations.map((d) =>
          isObject(d) ? { ...d, element: nestElement(d.element) } : d,
        ),
      }
    : fly

const nestPage = (page: unknown): unknown => {
  if (!isObject(page)) return page
  const out = nest(page, APP_PAGE)
  if (Array.isArray(page.elements)) out.elements = page.elements.map((el) => nestElement(el))
  if (out.flyThrough !== undefined) out.flyThrough = nestFlyThrough(out.flyThrough)
  return out
}

/**
 * The document (as the model holds it, defaults already left out) in the file's shape: the
 * `app` objects at every level and the pages inline. `inPackage` splits that further.
 */
export function nestApp(doc: Json): Json {
  const out = nest(doc, APP_DOC)
  if (out.flyThrough !== undefined) out.flyThrough = nestFlyThrough(out.flyThrough)
  if (Array.isArray(doc.pages)) out.pages = doc.pages.map(nestPage)
  if (Array.isArray(doc.masters))
    out.masters = doc.masters.map((m) => (isObject(m) ? { ...m, page: nestPage(m.page) } : m))
  return out
}

/** an element that uses a field minor 1 brought, itself or inside it */
const usesMinor1 = (el: unknown, depth = 0): boolean =>
  isObject(el) &&
  // an unknown element's fields are its own, whatever their names
  !isOpaque(el) &&
  depth <= 64 &&
  (el.diagram !== undefined ||
    el.diagramParts !== undefined ||
    (typeof el.alt === 'string' && (el.type !== 'image' || el.alt.length > 250)) ||
    (isObject(el.connector) && el.connector.bend !== undefined) ||
    (isObject(el.clip) && (el.clip.still ?? el.clip.voice) !== undefined) ||
    [el.animation, ...(Array.isArray(el.animations) ? el.animations : [])].some(
      (animation) => isObject(animation) && animation.pptxPreset !== undefined,
    ) ||
    (Array.isArray(el.children) && el.children.some((child) => usesMinor1(child, depth + 1))))
/** a fly-through's own elements, also those its present kind does not show: the file has them */
const flyThroughUsesMinor1 = (fly: unknown): boolean =>
  isObject(fly) &&
  [fly.decorations, fly.objects].some(
    (list) => Array.isArray(list) && list.some((d) => isObject(d) && usesMinor1(d.element)),
  )
const pageUsesMinor1 = (page: unknown): boolean =>
  isObject(page) &&
  (page.fold !== undefined ||
    page.timeline !== undefined ||
    page.hidesGraphics !== undefined ||
    (Array.isArray(page.elements) && page.elements.some((el) => usesMinor1(el))) ||
    flyThroughUsesMinor1(page.flyThrough))

/**
 * The lowest minor the file uses (docs/format/README.md, Versions and extensions). A field
 * that raises the minor is added here, in CHANGELOG.md and in `GLAD_MINOR` together.
 */
const minorOf = (doc: Json, pages: readonly unknown[]): number =>
  doc.recording !== undefined ||
  (isObject(doc.site) && doc.site.publish !== undefined) ||
  pages.some(pageUsesMinor1) ||
  flyThroughUsesMinor1(doc.flyThrough) ||
  (Array.isArray(doc.masters) &&
    doc.masters.some((m) => isObject(m) && (m.copyOf !== undefined || pageUsesMinor1(m.page))))
    ? 1
    : 0

/**
 * The package's JSON entries for the document in the file's shape (`nestApp`): its
 * `document.json` with the list of page file names, and each page's file, as laid-out text.
 */
export function packageJson(fileShaped: Json): Map<string, string> {
  const pages = Array.isArray(fileShaped.pages) ? (fileShaped.pages as Json[]) : []
  const names = pageNames(pages.map((page) => page?.id))
  const minor = minorOf(fileShaped, pages)
  const document = { ...fileShaped, ...(minor ? { minor } : {}), pages: names }
  const entries = new Map([['document.json', formatGladJson(document)]])
  pages.forEach((page, n) => entries.set(pagePath(names[n]!), formatGladJson(page)))
  return entries
}

/** What reading a package found besides the document (`readGlad`'s `notes`). */
export interface GladReadNotes {
  /** the file's version when it is a newer minor of this major: it opens read-only */
  newer?: { schema: number; minor: number }
  /** the fields of a newer minor this version dropped, by their place */
  ignored?: string[]
  /** the values the reader reset to their default or dropped, by their place */
  resets?: string[]
  /** the keys inside a field that the format does not define, kept as written (glad-nested.ts) */
  unknown?: string[]
  /** the package's entries that are not part of it (a save leaves them out), by path */
  extra?: string[]
}

export const newNotes = (): GladReadNotes => ({ ignored: [], resets: [], unknown: [], extra: [] })

/** a value as a note shows it: JSON, cut short */
const shown = (value: unknown) => {
  const text = JSON.stringify(value) ?? String(value)
  return text.length > 60 ? `${text.slice(0, 57)}...` : text
}

/**
 * What the reader's checks changed in a document, as "<path> …" lines: a value reset or
 * dropped, items dropped from a list. What they added (a table's missing cells) is not a
 * reset, nor a colour written in other letter case.
 */
export function resetsOf(before: unknown, after: unknown, path = ''): string[] {
  const at = path || '(the document)'
  if (Array.isArray(before)) {
    if (!Array.isArray(after)) return [`${at}: ${shown(before)} was reset to ${shown(after)}`]
    if (after.length < before.length)
      return [`${at}: ${before.length - after.length} of ${before.length} items were dropped`]
    return before.flatMap((item, n) => resetsOf(item, after[n], `${path}[${n}]`))
  }
  if (isObject(before)) {
    if (!isObject(after)) return [`${at}: ${shown(before)} was reset to ${shown(after)}`]
    return Object.keys(before).flatMap((key) => {
      const inner = path ? `${path}.${key}` : key
      if (key in after) return resetsOf(before[key], after[key], inner)
      // an override that holds nothing (`responsive: {tablet: {}}`) loses nothing when dropped,
      // nor does an empty list or a switch that is off
      return holdsNothing(before[key]) ? [] : [`${inner}: ${shown(before[key])} was dropped`]
    })
  }
  const same =
    before === after ||
    (typeof before === 'string' &&
      typeof after === 'string' &&
      before.toLowerCase() === after.toLowerCase())
  return same ? [] : [`${at}: ${shown(before)} was reset to ${shown(after)}`]
}

const holdsNothing = (value: unknown): boolean =>
  value === false ||
  ((isObject(value) || Array.isArray(value)) && Object.values(value).every(holdsNothing))

/** a refusal of the package, "Not a valid .glad design file: …" */
type Fail = (reason: string) => never

/** `value`'s `app` object lifted back into its fields; an unknown one is a stray */
function lift(
  value: Json,
  app: ReadonlySet<string> | undefined,
  path: string,
  stray: (path: string, drop: () => void) => void,
): void {
  for (const key of Object.keys(value))
    if (app?.has(key)) stray(`${path}${key} (belongs in "app")`, () => delete value[key])
  if (value.app === undefined) return
  const own = value.app
  delete value.app
  if (!isObject(own)) return stray(`${path}app (not a JSON object)`, () => {})
  for (const [key, item] of Object.entries(own))
    if (app?.has(key)) value[key] = item
    else stray(`${path}app.${key}`, () => {})
}

function liftElements(list: unknown, path: string, stray: Parameters<typeof lift>[3], depth = 0) {
  if (!Array.isArray(list) || depth > 64) return
  for (const [n, el] of list.entries()) {
    if (!isObject(el)) continue
    if (!APP_ELEMENT.has(el.type as string)) {
      list[n] = { ...el, [opaqueElement]: { original: el } }
      continue
    }
    lift(el, APP_ELEMENT.get(el.type as string), `${path}[${n}].`, stray)
    liftElements(el.children, `${path}[${n}].children`, stray, depth + 1)
  }
}

function liftFlyThrough(fly: unknown, path: string, stray: Parameters<typeof lift>[3]) {
  if (!isObject(fly) || !Array.isArray(fly.decorations)) return
  for (const [n, d] of fly.decorations.entries()) {
    if (!isObject(d)) continue
    const one = [d.element]
    liftElements(one, `${path}flyThrough.decorations[${n}].element`, stray)
    d.element = one[0]
  }
}

function liftPage(page: unknown, path: string, stray: Parameters<typeof lift>[3]) {
  if (!isObject(page)) return
  lift(page, APP_PAGE, path, stray)
  liftElements(page.elements, `${path}elements`, stray)
  liftFlyThrough(page.flyThrough, path, stray)
}

/**
 * The document of a package's entries in the model's shape: `document.json` checked for its
 * version, each page of its list read from its file, the `app` objects lifted. Media paths
 * stay as they are. `where` names a path of the result by its file (for the later checks).
 */
export function assemblePackage(
  text: (path: string) => string | undefined,
  paths: Iterable<string>,
  fail: Fail,
  notes?: GladReadNotes,
): { doc: Json; where: (path: string) => string } {
  const parse = (path: string): Json => {
    let value: unknown
    try {
      value = JSON.parse(text(path)!)
    } catch {
      fail(`${path} is not JSON`)
    }
    if (!isObject(value)) fail(`${path} is not a JSON object`)
    return value as Json
  }
  if (text('document.json') === undefined) fail('no document.json')
  const doc = parse('document.json')
  const { schema, minor = 0 } = doc
  if (typeof schema === 'number' && schema > GLAD_SCHEMA_VERSION)
    throw new NewerFormatError({
      format: GLAD_FORMAT,
      fileSchema: schema,
      appSchema: GLAD_SCHEMA_VERSION,
    })
  if (schema !== GLAD_SCHEMA_VERSION) fail(`schema is not ${GLAD_SCHEMA_VERSION}`)
  if (!(Number.isInteger(minor) && (minor as number) >= 0))
    fail('minor is not a whole number of 0 or more')
  delete doc.minor
  const newer = (minor as number) > GLAD_MINOR
  if (newer && notes) notes.newer = { schema, minor: minor as number }

  // the page order and each page's file
  const names = doc.pages
  if (!Array.isArray(names) || names.length === 0) fail('no pages')
  const seen = new Set<string>()
  for (const name of names as unknown[]) {
    if (typeof name !== 'string' || !PAGE_NAME.test(name))
      fail(`pages lists ${JSON.stringify(name).slice(0, 80)}, which is not a page file name`)
    if (seen.has(name.toLowerCase())) fail(`pages lists ${name} twice`)
    seen.add(name.toLowerCase())
    if (text(pagePath(name)) === undefined)
      fail(`pages lists ${name}, but ${pagePath(name)} is missing`)
  }
  for (const path of paths) {
    const name = /^pages\/(.+)\.json$/.exec(path)?.[1]
    // a page file the list lost (a merge that kept one side of the list) is never dropped unseen
    if (path.startsWith('pages/') && !(name && (names as string[]).includes(name)))
      fail(`${path} is not a page document.json lists`)
  }
  const files = (names as string[]).map(pagePath)
  doc.pages = files.map(parse)

  // a path of the assembled document, by the file that holds it
  const where = (path: string) => {
    const page = /^pages\[(\d+)\]\.?/.exec(path)
    return page
      ? `${files[Number(page[1])]}: ${path.slice(page[0].length)}`
      : `document.json: ${path}`
  }
  const stray = (path: string, drop: () => void) => {
    if (!newer) fail(`unknown field ${where(path)}; another tool's data belongs in "extensions"`)
    drop()
    notes?.ignored?.push(where(path))
  }
  lift(doc, APP_DOC, '', stray)
  liftFlyThrough(doc.flyThrough, '', stray)
  ;(doc.pages as Json[]).forEach((page, n) => liftPage(page, `pages[${n}].`, stray))
  if (Array.isArray(doc.masters))
    doc.masters.forEach((m, n) => isObject(m) && liftPage(m.page, `masters[${n}].page.`, stray))
  return { doc, where }
}
