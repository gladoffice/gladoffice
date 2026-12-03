// SPDX-License-Identifier: Apache-2.0
// The package's own XML read with the repair's tokenizer (xml.ts), so comments, processing
// instructions, CDATA, either quote, explicit end tags and escaped attribute values read as
// Office reads them. Relationships, content-type overrides and any named element, each with
// the span of text it covers, for every reader and writer of these parts (the xlsx save
// planner, Sheets' part names, this repair).
import { decode, localName, parse, walk, type El } from './xml'

/** An element of a part: its decoded attributes and the text it covers, `[start, end)`. */
export interface XmlElementSpan {
  /** attribute values by qualified name, entities decoded */
  readonly attributes: ReadonlyMap<string, string>
  readonly start: number
  readonly end: number
}

const ATTRIBUTE = /\s([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

/** The open tag's attributes; a raw tab or line break in a value reads as a space (XML). */
function attributesOf(el: El): Map<string, string> {
  const out = new Map<string, string>()
  for (const match of el.open.matchAll(ATTRIBUTE))
    out.set(match[1]!, decode((match[2] ?? match[3] ?? '').replace(/[\t\n\r]/g, ' ')))
  return out
}

/**
 * The elements named `local` (any prefix) in document order, only those whose parent is
 * named `parent` when one is given; none when the part is not well-formed.
 */
export function xmlElements(xml: string, local: string, parent?: string): XmlElementSpan[] {
  const doc = parse(xml)
  if (!doc) return []
  return walk(doc.root)
    .filter(
      (el) => localName(el) === local && (parent === undefined || localName(el.parent!) === parent),
    )
    .map((el) => ({ attributes: attributesOf(el), start: el.s, end: el.e }))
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
  return xmlElements(xml, 'Relationship').flatMap(({ attributes, start, end }) => {
    const type = attributes.get('Type')
    const target = attributes.get('Target')
    if (type === undefined || target === undefined) return []
    const id = attributes.get('Id')
    const external = attributes.get('TargetMode') === 'External'
    return [{ id, type, target, external, start, end }]
  })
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
  return xmlElements(xml, 'Override').flatMap(({ attributes, start, end }) => {
    const partName = attributes.get('PartName')
    if (partName === undefined) return []
    const contentType = attributes.get('ContentType') ?? ''
    return [{ partName: partName.replace(/^\//, ''), contentType, start, end }]
  })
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
