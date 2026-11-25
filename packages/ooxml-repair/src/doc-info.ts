// SPDX-License-Identifier: Apache-2.0
// Document properties: Info (docs/spec/document-info.md): the title, author, subject,
// keywords, category and comments of `docProps/core.xml` and the company of `app.xml`, read
// from a Word, Excel or PowerPoint package. DOM-free and light: the editors read it on open;
// the writer (doc-info-write.ts) loads on use.
import { unzipSync } from 'fflate'
import { resolveTarget } from './package'
import { attr, children, localName, parse, textOf, type El } from './xml'

export const DOC_INFO_FIELDS = [
  'title',
  'author',
  'subject',
  'keywords',
  'category',
  'comments',
  'company',
] as const
export type DocInfoField = (typeof DOC_INFO_FIELDS)[number]
/** the fields with a value; an absent or empty field has none */
export type DocInfo = Partial<Record<DocInfoField, string>>

const DC = 'http://purl.org/dc/elements/1.1/'
const CP = 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties'
const EP = 'http://schemas.openxmlformats.org/officeDocument/2006/extended-properties'

export interface DocInfoPlace {
  part: 'core' | 'app'
  /** the element's namespace and local name */
  ns: string
  name: string
  /** the prefix a new element takes where the part has none for `ns` */
  prefix: string
}

/** where each field lives */
export const DOC_INFO_PLACES: Record<DocInfoField, DocInfoPlace> = {
  title: { part: 'core', ns: DC, name: 'title', prefix: 'dc' },
  author: { part: 'core', ns: DC, name: 'creator', prefix: 'dc' },
  subject: { part: 'core', ns: DC, name: 'subject', prefix: 'dc' },
  keywords: { part: 'core', ns: CP, name: 'keywords', prefix: 'cp' },
  category: { part: 'core', ns: CP, name: 'category', prefix: 'cp' },
  comments: { part: 'core', ns: DC, name: 'description', prefix: 'dc' },
  company: { part: 'app', ns: EP, name: 'Company', prefix: 'ep' },
}

/** the relationship type (its last segment) of each properties part */
export const PROPERTY_PARTS = { core: 'core-properties', app: 'extended-properties' } as const

/** Two Infos say the same: every field equal, an empty one equal to an absent one. */
export const sameDocInfo = (a: DocInfo, b: DocInfo): boolean =>
  DOC_INFO_FIELDS.every((field) => (a[field] ?? '') === (b[field] ?? ''))

/** The Info without its empty fields, in field order. */
export function cleanDocInfo(info: DocInfo): DocInfo {
  const out: DocInfo = {}
  for (const field of DOC_INFO_FIELDS) if (info[field]) out[field] = info[field]
  return out
}

/** the namespace of an element's own prefix */
const nsOf = (el: El) => {
  const i = el.name.indexOf(':')
  return el.scope.get(i < 0 ? '' : el.name.slice(0, i))
}

/** The elements of `root` that hold `place`'s field. */
export const fieldElements = (root: El, place: DocInfoPlace): El[] =>
  children(root).filter((el) => localName(el) === place.name && nsOf(el) === place.ns)

/** The properties parts the package relationships (`_rels/.rels`) name. */
export function propertyParts(rels: string | undefined): { core?: string; app?: string } {
  const root = rels ? parse(rels)?.root : undefined
  const out: { core?: string; app?: string } = {}
  for (const rel of root ? children(root) : []) {
    const type = attr(rel, 'Type') ?? ''
    const target = attr(rel, 'Target')
    if (!target || attr(rel, 'TargetMode') === 'External') continue
    for (const part of ['core', 'app'] as const)
      if (!out[part] && type.endsWith(`/${PROPERTY_PARTS[part]}`))
        out[part] = resolveTarget('_rels/.rels', target)
  }
  return out
}

type Parts = Record<string, Uint8Array>
const text = (bytes: Uint8Array | undefined) =>
  bytes ? new TextDecoder().decode(bytes) : undefined

/** Only the named entries of a ZIP; none when the bytes are not one. */
function entries(bytes: Uint8Array, names: Set<string>): Parts {
  try {
    return unzipSync(bytes, { filter: (file) => names.has(file.name) })
  } catch {
    return {}
  }
}

/**
 * The Info of a docx, xlsx or pptx (any variant), from its bytes or its unzipped parts;
 * `{}` for a package without properties or bytes that are not a package.
 */
export function readDocInfo(source: Uint8Array | Parts): DocInfo {
  const get =
    source instanceof Uint8Array
      ? (names: string[]) => entries(source, new Set(names))
      : (names: string[]) => Object.fromEntries(names.map((n) => [n, source[n]!]))
  const places = propertyParts(text(get(['_rels/.rels'])['_rels/.rels']))
  const wanted = [places.core, places.app].filter((n): n is string => !!n)
  const parts = wanted.length ? get(wanted) : {}
  const roots = {
    core: places.core ? parse(text(parts[places.core]) ?? '')?.root : undefined,
    app: places.app ? parse(text(parts[places.app]) ?? '')?.root : undefined,
  }
  const info: DocInfo = {}
  for (const field of DOC_INFO_FIELDS) {
    const place = DOC_INFO_PLACES[field]
    const root = roots[place.part]
    const el = root && fieldElements(root, place)[0]
    const value = el ? textOf(el) : ''
    if (value) info[field] = value
  }
  return info
}
