// SPDX-License-Identifier: Apache-2.0
// The package's own XML read and written with the repair's tokenizer (xml.ts), so comments,
// processing instructions, CDATA, either quote, explicit end tags and escaped attribute
// values read as Office reads them. Elements are matched by namespace and path from the
// root, never by a local name anywhere in the tree, and each comes with the span of text it
// covers: writers add an element inside its parent (with the parent's prefix) and remove one
// by its span, so a part's other bytes never change. Used by every reader and writer of
// relationships, content types and the workbook's sheet list (the xlsx save planner, Sheets'
// part names, this repair).
import { decode, parse, type El } from './xml'

export { decode as decodeXml, scanElements, type ScannedElement } from './xml'

/** the last segment of a relationship's type, a strict package's names as a usual one's */
export const relType = (type: string): string =>
  type.slice(type.lastIndexOf('/') + 1).replace(/^(extended|custom)Properties$/, '$1-properties')

/** the part a relationship target names, from the .rels part that holds it */
export function resolveTarget(relsPart: string, target: string): string {
  let t: string
  try {
    t = decodeURIComponent(target.split('#')[0]!)
  } catch {
    t = target
  }
  if (t.startsWith('/')) return t.slice(1)
  const base = relsPart
    .replace(/_rels\/[^/]*\.rels$/, '')
    .split('/')
    .filter(Boolean)
  for (const seg of t.split('/')) {
    if (seg === '..') base.pop()
    else if (seg && seg !== '.') base.push(seg)
  }
  return base.join('/')
}

/** The package relationships namespace. */
export const RELATIONSHIPS_NAMESPACES = [
  'http://schemas.openxmlformats.org/package/2006/relationships',
] as const
export const CONTENT_TYPES_NAMESPACES = [
  'http://schemas.openxmlformats.org/package/2006/content-types',
] as const
/** SpreadsheetML's main namespace, transitional and strict. */
export const SPREADSHEETML_NAMESPACES = [
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://purl.oclc.org/ooxml/spreadsheetml/main',
  // Excel 2007's beta wrote this main namespace, and files from it are still around
  'http://schemas.microsoft.com/office/excel/2006/2',
] as const

/** The Office relationships namespace (`r:id`), transitional and strict. */
export const OFFICE_RELATIONSHIPS_NAMESPACES = [
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  'http://purl.oclc.org/ooxml/officeDocument/relationships',
] as const

/** An element of a part: its decoded attributes and the text it covers, `[start, end)`. */
export interface XmlElementSpan {
  /** attribute values by qualified name, entities decoded */
  readonly attributes: ReadonlyMap<string, string>
  /** the namespaces in scope on the element, by prefix ('' the default), URIs decoded */
  readonly scope: ReadonlyMap<string, string>
  /** its character data, entities decoded and CDATA read as text (comments skipped) */
  readonly text: string
  readonly start: number
  readonly end: number
  /** the element's prefix ('' for none) */
  readonly prefix: string
  /** where its content starts and ends: after its open tag and at its end tag (both `end`
   * when it closes itself) */
  readonly contentStart: number
  readonly contentEnd: number
  readonly selfClosing: boolean
}

const ATTRIBUTE = /\s([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

/** The open tag's attributes; a raw tab or line break in a value reads as a space (XML). */
function attributesOf(el: El): Map<string, string> {
  const out = new Map<string, string>()
  for (const match of el.open.matchAll(ATTRIBUTE))
    out.set(match[1]!, decode((match[2] ?? match[3] ?? '').replace(/[\t\n\r]/g, ' ')))
  return out
}

function qualifiedName(el: El): string {
  return /^<([^\s/>]+)/.exec(el.open)?.[1] ?? ''
}

/** `el` is `local` in one of `namespaces`, or unprefixed in a part that declares none */
function named(el: El, namespaces: readonly string[], local: string): boolean {
  const qname = qualifiedName(el)
  const colon = qname.indexOf(':')
  const prefix = colon < 0 ? '' : qname.slice(0, colon)
  if (qname.slice(colon + 1) !== local) return false
  const namespace = el.scope.get(prefix)
  return namespace === undefined ? prefix === '' : namespaces.includes(namespace)
}

/** The character data below `el`: text decoded, CDATA as written, comments and PIs skipped */
function textContent(el: El): string {
  let out = ''
  for (const kid of el.kids) {
    if (typeof kid !== 'string') out += textContent(kid)
    else if (kid.startsWith('<![CDATA[')) out += kid.slice(9, -3)
    else if (!kid.startsWith('<')) out += decode(kid)
  }
  return out
}

/**
 * The value of attribute `local` in one of `namespaces` on `element` (`r:id` under any
 * prefix bound to the Office relationships namespace, never a vendor's `v:id`).
 */
export function attributeIn(
  element: XmlElementSpan,
  namespaces: readonly string[],
  local: string,
): string | undefined {
  for (const [name, value] of element.attributes) {
    const colon = name.indexOf(':')
    if (colon < 0 || name.slice(colon + 1) !== local) continue
    const namespace = element.scope.get(name.slice(0, colon))
    if (namespace !== undefined && namespaces.includes(namespace)) return value
  }
  return undefined
}

const PROLOG_ITEM = /\s*(?:<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)/y
const START_TAG = /\s*(<(?:[^>"']|"[^"]*"|'[^']*')*>)/y

/**
 * The root element's start tag, `[start, end)`, found without parsing the part (it may be a
 * large worksheet): declarations, comments and processing instructions before it are
 * skipped, so markup inside a leading comment is never taken for the root.
 */
export function rootStartTag(xml: string): { start: number; end: number } | undefined {
  let at = xml.charCodeAt(0) === 0xfeff ? 1 : 0
  for (;;) {
    PROLOG_ITEM.lastIndex = at
    if (!PROLOG_ITEM.exec(xml)) break
    at = PROLOG_ITEM.lastIndex
  }
  START_TAG.lastIndex = at
  const match = START_TAG.exec(xml)
  if (!match?.[1] || match[1].startsWith('</') || match[1].startsWith('<!')) return undefined
  return { start: START_TAG.lastIndex - match[1].length, end: START_TAG.lastIndex }
}

/**
 * `xml` without the fallbacks of its alternate contents: a text box's VML fallback repeats
 * what its choice holds, and Office reads one of the two. An empty one is matched on its own,
 * so that no search for a close tag takes what follows it.
 */
export const withoutFallbacks = (xml: string): string =>
  xml.replace(/<mc:Fallback\b(?:[^>]*\/>|[\s\S]*?<\/mc:Fallback>)/g, '')

const TAG_NAME = /^<[^\s/>]+/
const TAG_ATTRIBUTE = /\s+([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y

/** An open tag's attributes by qualified name, read one by one (values decoded). */
export function tagAttributes(tag: string): Map<string, string> {
  const out = new Map<string, string>()
  TAG_ATTRIBUTE.lastIndex = TAG_NAME.exec(tag)?.[0].length ?? 0
  for (let match = TAG_ATTRIBUTE.exec(tag); match; match = TAG_ATTRIBUTE.exec(tag))
    out.set(match[1]!, decode(match[2] ?? match[3] ?? ''))
  return out
}

/**
 * An open tag's attributes by qualified name, or null when the tag does not read as
 * name="value" pairs to its end (`<hyperlink typo location="…"/>`): a writer must not
 * take an attribute it could not read for an absent one.
 */
export function strictTagAttributes(tag: string): Map<string, string> | null {
  const out = new Map<string, string>()
  TAG_ATTRIBUTE.lastIndex = TAG_NAME.exec(tag)?.[0].length ?? 0
  let at = TAG_ATTRIBUTE.lastIndex
  for (let match = TAG_ATTRIBUTE.exec(tag); match; match = TAG_ATTRIBUTE.exec(tag)) {
    out.set(match[1]!, decode(match[2] ?? match[3] ?? ''))
    at = TAG_ATTRIBUTE.lastIndex
  }
  return /^\s*\/?>$/.test(tag.slice(at)) ? out : null
}

/**
 * An open tag (or empty element) with attribute `name` set to `value` (in place, else
 * last) or removed for undefined. The tag is read attribute by attribute, so text inside
 * another attribute's value (`comment='localSheetId="9"'`) is never taken for one.
 */
export function setAttribute(tag: string, name: string, value: string | undefined): string {
  let at = TAG_NAME.exec(tag)?.[0].length ?? 0
  let found: { start: number; end: number } | undefined
  TAG_ATTRIBUTE.lastIndex = at
  for (let match = TAG_ATTRIBUTE.exec(tag); match; match = TAG_ATTRIBUTE.exec(tag)) {
    if (match[1] === name) found = { start: match.index, end: TAG_ATTRIBUTE.lastIndex }
    at = TAG_ATTRIBUTE.lastIndex
  }
  const written = value === undefined ? '' : ` ${name}="${escapeAttribute(value)}"`
  if (found) return tag.slice(0, found.start) + written + tag.slice(found.end)
  if (value === undefined) return tag
  return tag.slice(0, at) + written + tag.slice(at)
}

function span(el: El): XmlElementSpan {
  const qname = qualifiedName(el)
  const colon = qname.indexOf(':')
  const selfClosing = el.close === ''
  return {
    attributes: attributesOf(el),
    scope: el.scope,
    // read on first use: most callers never need an element's text
    get text() {
      return textContent(el)
    },
    start: el.s,
    end: el.e,
    prefix: colon < 0 ? '' : qname.slice(0, colon),
    contentStart: selfClosing ? el.e : el.s + el.open.length,
    contentEnd: selfClosing ? el.e : el.e - el.close.length,
    selfClosing,
  }
}

/**
 * The elements at `path` from the root (`['workbook', 'sheets', 'sheet']`) in one of
 * `namespaces`, in document order; none when the part is not well-formed.
 */
export function xmlElements(
  xml: string,
  namespaces: readonly string[],
  path: readonly string[],
): XmlElementSpan[] {
  const doc = parse(xml)
  if (!doc || !path.length || !named(doc.root, namespaces, path[0]!)) return []
  let level: El[] = [doc.root]
  for (const local of path.slice(1)) {
    level = level.flatMap((el) =>
      el.kids.filter((kid): kid is El => typeof kid !== 'string' && named(kid, namespaces, local)),
    )
  }
  return level.map(span)
}

export interface OpcRelationship {
  readonly id: string | undefined
  readonly type: string
  readonly target: string
  readonly external: boolean
  readonly start: number
  readonly end: number
}

/** A relationships part's relationships (those without a type or target name nothing). */
export function readRelationships(xml: string): OpcRelationship[] {
  return xmlElements(xml, RELATIONSHIPS_NAMESPACES, ['Relationships', 'Relationship']).flatMap(
    ({ attributes, start, end }) => {
      const type = attributes.get('Type')
      const target = attributes.get('Target')
      if (type === undefined || target === undefined) return []
      const id = attributes.get('Id')
      const external = attributes.get('TargetMode') === 'External'
      return [{ id, type, target, external, start, end }]
    },
  )
}

/** Whether a relationships part still holds any relationship element. */
export function holdsRelationships(xml: string): boolean {
  return xmlElements(xml, RELATIONSHIPS_NAMESPACES, ['Relationships', 'Relationship']).length > 0
}

export interface OpcOverride {
  /** the part name without its leading slash, as written (percent escapes kept) */
  readonly partName: string
  readonly contentType: string
  readonly start: number
  readonly end: number
}

/** The content-type overrides of `[Content_Types].xml`. */
export function readOverrides(xml: string): OpcOverride[] {
  return xmlElements(xml, CONTENT_TYPES_NAMESPACES, ['Types', 'Override']).flatMap(
    ({ attributes, start, end }) => {
      const partName = attributes.get('PartName')
      if (partName === undefined) return []
      const contentType = attributes.get('ContentType') ?? ''
      return [{ partName: partName.replace(/^\//, ''), contentType, start, end }]
    },
  )
}

/** The extensions `[Content_Types].xml` gives a default content type, lowercase. */
export function readDefaultExtensions(xml: string): Set<string> {
  return new Set(
    xmlElements(xml, CONTENT_TYPES_NAMESPACES, ['Types', 'Default']).flatMap(({ attributes }) => {
      const extension = attributes.get('Extension')
      return extension === undefined ? [] : [extension.toLowerCase()]
    }),
  )
}

/** The two namespaces of Office's own relationship types, transitional and strict. */
const OFFICE_RELATIONSHIPS = [
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/',
  'http://purl.oclc.org/ooxml/officeDocument/relationships/',
]

/** `styles` for Office's styles relationship type; undefined for another producer's type. */
export function officeRelationshipKind(type: string): string | undefined {
  const base = OFFICE_RELATIONSHIPS.find((prefix) => type.startsWith(prefix))
  return base === undefined ? undefined : type.slice(base.length)
}

/** `xml` without the given spans, each with the white space after it. */
export function withoutSpans(
  xml: string,
  spans: readonly { readonly start: number; readonly end: number }[],
): string {
  let out = xml
  for (const { start, end } of [...spans].sort((a, b) => b.start - a.start)) {
    let after = end
    while (after < out.length && /\s/.test(out[after]!)) after++
    out = out.slice(0, start) + out.slice(after)
  }
  return out
}

/** `xml` with each span replaced by its text; spans must not overlap. */
export function spliceSpans(
  xml: string,
  edits: readonly { readonly start: number; readonly end: number; readonly text: string }[],
): string {
  if (edits.length === 0) return xml
  // one pass in document order: a worksheet with thousands of edits is built once
  const parts: string[] = []
  let at = 0
  for (const { start, end, text } of [...edits].sort((a, b) => a.start - b.start)) {
    parts.push(xml.slice(at, start), text)
    at = end
  }
  parts.push(xml.slice(at))
  return parts.join('')
}

/** `value` as element text; a carriage return is a character reference, since XML reads
 *  a raw one as a line feed (a formula's string would change). */
export function escapeElementText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r/g, '&#13;')
}

/** `value` as an attribute value in double quotes; a tab, line feed or carriage return is
 *  a character reference, since XML reads a raw one in an attribute as a space. */
export function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#9;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;')
}

/** An empty element `local` with `prefix` and the given attributes, values escaped. */
export function elementMarkup(
  prefix: string,
  local: string,
  attributes: readonly (readonly [string, string | undefined])[],
): string {
  const name = prefix ? `${prefix}:${local}` : local
  const attrs = attributes
    .filter((pair): pair is readonly [string, string] => pair[1] !== undefined)
    .map(([key, value]) => ` ${key}="${escapeAttribute(value)}"`)
    .join('')
  return `<${name}${attrs}/>`
}

/**
 * `xml` with `markup(prefix)` as the last child of the first element at `path`, written with
 * that element's prefix (a self-closing parent is opened); undefined when there is none.
 */
export function appendChild(
  xml: string,
  namespaces: readonly string[],
  path: readonly string[],
  markup: (prefix: string) => string,
): string | undefined {
  const parent = xmlElements(xml, namespaces, path)[0]
  if (!parent) return undefined
  const child = markup(parent.prefix)
  if (!parent.selfClosing)
    return xml.slice(0, parent.contentEnd) + child + xml.slice(parent.contentEnd)
  const tag = xml.slice(parent.start, parent.end)
  const name = /^<([^\s/>]+)/.exec(tag)![1]!
  const open = tag.replace(/\s*\/>$/, '>')
  return xml.slice(0, parent.start) + open + child + `</${name}>` + xml.slice(parent.end)
}

/** A relationships part with no relationship, for a part that has none yet. */
export const EMPTY_RELATIONSHIPS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  `<Relationships xmlns="${RELATIONSHIPS_NAMESPACES[0]}"></Relationships>`

export interface NewRelationship {
  readonly id: string
  readonly type: string
  readonly target: string
  readonly external?: boolean
}

/** A relationships part (a new one when `xml` is undefined) with `relationships` added. */
export function addRelationship(
  xml: string | undefined,
  ...relationships: readonly NewRelationship[]
): string {
  const added = appendChild(
    xml ?? EMPTY_RELATIONSHIPS,
    RELATIONSHIPS_NAMESPACES,
    ['Relationships'],
    (prefix) =>
      relationships
        .map(({ id, type, target, external }) =>
          elementMarkup(prefix, 'Relationship', [
            ['Id', id],
            ['Type', type],
            ['Target', target],
            ['TargetMode', external ? 'External' : undefined],
          ]),
        )
        .join(''),
  )
  if (added === undefined) throw new Error('The part is not a relationships part.')
  return added
}

/** `[Content_Types].xml` with an override for `partName` (no leading slash). */
export function addOverride(xml: string, partName: string, contentType: string): string {
  const added = appendChild(xml, CONTENT_TYPES_NAMESPACES, ['Types'], (prefix) =>
    elementMarkup(prefix, 'Override', [
      ['PartName', `/${partName}`],
      ['ContentType', contentType],
    ]),
  )
  if (added === undefined) throw new Error('[Content_Types].xml has no Types element.')
  return added
}

/** `[Content_Types].xml` with a default content type for `extension`. */
export function addDefault(xml: string, extension: string, contentType: string): string {
  const added = appendChild(xml, CONTENT_TYPES_NAMESPACES, ['Types'], (prefix) =>
    elementMarkup(prefix, 'Default', [
      ['Extension', extension],
      ['ContentType', contentType],
    ]),
  )
  if (added === undefined) throw new Error('[Content_Types].xml has no Types element.')
  return added
}

/** A part name as a URI names it, its percent escapes decoded (as written when invalid). */
export function decodePartName(name: string): string {
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}
