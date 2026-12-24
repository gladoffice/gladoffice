// SPDX-License-Identifier: Apache-2.0
// Document properties: Info (docs/spec/document-info.md): the title, creator, subject,
// keywords, category, description and language of `docProps/core.xml` and the company of
// `app.xml`, read from a Word, Excel or PowerPoint package. DOM-free and light: the editors
// read it on open; the writer (doc-info-write.ts) loads on use.
import { unzipSync } from 'fflate'
import { joinList, splitKeywords, splitNames } from '@gladoffice/gladformat/metadata'
import { relType, resolveTarget } from './opc'
import { attr, children, localName, parse, textOf, type El } from './xml'
import { cleanDocInfo, type DocInfo } from './doc-info-fields'

export {
  DOC_INFO_FIELDS,
  OFFICE_INFO_FIELDS,
  cleanDocInfo,
  sameDocInfo,
  type DocInfo,
  type DocInfoField,
} from './doc-info-fields'

/** the elements Info lives in, each one string */
export const OFFICE_FIELDS = [
  'title',
  'creator',
  'subject',
  'keywords',
  'category',
  'description',
  'language',
  'company',
] as const
export type OfficeField = (typeof OFFICE_FIELDS)[number]
export type OfficeValues = Partial<Record<OfficeField, string>>

/**
 * Info as Office holds it (docs/format/README.md, In other formats): the authors' names and
 * the keywords joined with "; ", the primary language; license and source have no place.
 */
export function toOfficeValues(info: DocInfo): OfficeValues {
  const out: Partial<Record<OfficeField, string | undefined>> = {
    title: info.title,
    creator: joinList((info.authors ?? []).map((a) => a.name)),
    subject: info.subject,
    keywords: joinList(info.keywords ?? []),
    category: info.category,
    description: info.description,
    language: info.language?.[0],
    company: info.company,
  }
  for (const field of OFFICE_FIELDS) if (!out[field]) delete out[field]
  return out as OfficeValues
}

/** Info from Office's strings: `dc:creator` split at `;` into authors, keywords at `;` or `,`. */
export function fromOfficeValues(values: OfficeValues): DocInfo {
  const { creator, keywords, language, ...rest } = values
  return cleanDocInfo({
    ...rest,
    ...(creator ? { authors: splitNames(creator).map((name) => ({ name })) } : {}),
    ...(keywords ? { keywords: splitKeywords(keywords) } : {}),
    ...(language?.trim() ? { language: [language.trim()] } : {}),
  })
}
const DC = 'http://purl.org/dc/elements/1.1/'
const CP = 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties'
const EP = 'http://schemas.openxmlformats.org/officeDocument/2006/extended-properties'
const EP_STRICT = 'http://purl.oclc.org/ooxml/officeDocument/extendedProperties'

export interface DocInfoPlace {
  part: 'core' | 'app'
  /** the element's namespace and local name */
  ns: string
  name: string
  /** the prefix a new element takes where the part has none for `ns` */
  prefix: string
}

/** where each field lives */
export const DOC_INFO_PLACES: Record<OfficeField, DocInfoPlace> = {
  title: { part: 'core', ns: DC, name: 'title', prefix: 'dc' },
  creator: { part: 'core', ns: DC, name: 'creator', prefix: 'dc' },
  subject: { part: 'core', ns: DC, name: 'subject', prefix: 'dc' },
  keywords: { part: 'core', ns: CP, name: 'keywords', prefix: 'cp' },
  category: { part: 'core', ns: CP, name: 'category', prefix: 'cp' },
  description: { part: 'core', ns: DC, name: 'description', prefix: 'dc' },
  language: { part: 'core', ns: DC, name: 'language', prefix: 'dc' },
  company: { part: 'app', ns: EP, name: 'Company', prefix: 'ep' },
}

/** the relationship type (its last segment) of each properties part */
export const PROPERTY_PARTS = { core: 'core-properties', app: 'extended-properties' } as const

/** whether `ns` is `place`'s namespace, in a strict package too */
export const holdsPlace = (ns: string | undefined, place: DocInfoPlace) =>
  (ns === EP_STRICT ? EP : ns) === place.ns

/** the namespace of an element's own prefix */
const nsOf = (el: El) => {
  const i = el.name.indexOf(':')
  return el.scope.get(i < 0 ? '' : el.name.slice(0, i))
}

/** The elements of `root` that hold `place`'s field. */
export const fieldElements = (root: El, place: DocInfoPlace): El[] =>
  children(root).filter((el) => localName(el) === place.name && holdsPlace(nsOf(el), place))

/** The properties parts the package relationships (`_rels/.rels`) name. */
export function propertyParts(rels: string | undefined): { core?: string; app?: string } {
  const root = rels ? parse(rels)?.root : undefined
  const out: { core?: string; app?: string } = {}
  for (const rel of root ? children(root) : []) {
    const type = relType(attr(rel, 'Type') ?? '')
    const target = attr(rel, 'Target')
    if (!target || attr(rel, 'TargetMode') === 'External') continue
    for (const part of ['core', 'app'] as const)
      if (!out[part] && type === PROPERTY_PARTS[part])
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
 * The Info of a docx, xlsx or pptx (any variant), from its bytes or its unzipped parts (an
 * object or a map);
 * `{}` for a package without properties or bytes that are not a package.
 */
export function readDocInfo(source: Uint8Array | Parts | Map<string, Uint8Array>): DocInfo {
  return fromOfficeValues(readOfficeValues(source))
}

/** Info's elements as Office holds them (one string each), from a package or its parts. */
export function readOfficeValues(
  source: Uint8Array | Parts | Map<string, Uint8Array>,
): OfficeValues {
  const get =
    source instanceof Uint8Array
      ? (names: string[]) => entries(source, new Set(names))
      : (names: string[]) =>
          Object.fromEntries(
            names.map((n) => [n, source instanceof Map ? source.get(n)! : source[n]!]),
          )
  const places = propertyParts(text(get(['_rels/.rels'])['_rels/.rels']))
  const wanted = [places.core, places.app].filter((n): n is string => !!n)
  const parts = wanted.length ? get(wanted) : {}
  const roots = {
    core: places.core ? parse(text(parts[places.core]) ?? '')?.root : undefined,
    app: places.app ? parse(text(parts[places.app]) ?? '')?.root : undefined,
  }
  const values: OfficeValues = {}
  for (const field of OFFICE_FIELDS) {
    const place = DOC_INFO_PLACES[field]
    const root = roots[place.part]
    const el = root && fieldElements(root, place)[0]
    const value = el ? textOf(el) : ''
    if (value) values[field] = value
  }
  return values
}
