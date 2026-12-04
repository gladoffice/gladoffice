// SPDX-License-Identifier: Apache-2.0
/**
 * The common metadata as Dublin Core RDF in an SVG's `<metadata>`, the form Inkscape writes
 * and reads (docs/format/README.md, Common metadata, In other formats; docs/spec/svg-editor.md,
 * File format, Info): the writer every SVG export shares and the reader of a parsed SVG root.
 * The reader takes text content only, so nothing of the markup reaches a page. DOM-free: the
 * reader walks an element the caller parsed, and the import takes the work read out of it.
 */
import { escapeMarkup } from '@gladoffice/platform/escape'
import {
  cleanMetadata,
  isEmptyMetadata,
  isSpdxExpression,
  readMetadata,
  splitKeywords,
  splitNames,
  type Metadata,
} from './metadata'

const SVG_NS = 'http://www.w3.org/2000/svg'
const RDF_NS = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'
const CC_NS = 'http://creativecommons.org/ns#'
const DC_NS = 'http://purl.org/dc/elements/1.1/'
const XML_NS = 'http://www.w3.org/XML/1998/namespace'
const XMLNS_NS = 'http://www.w3.org/2000/xmlns/'

/** Text as XML element content: characters XML forbids are left out, a CR kept as one. */
const xmlText = (text: string) =>
  escapeMarkup(
    // eslint-disable-next-line no-control-regex
    text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]/g, ''),
  ).replaceAll('\r', '&#13;')

/**
 * The metadata as a `<metadata>` element of Dublin Core, laid out an element per line for a
 * root child (two spaces of indent); '' when it holds nothing.
 */
export function dublinCoreMarkup(info: Metadata | undefined): string {
  if (isEmptyMetadata(info)) return ''
  const meta = cleanMetadata(info!)
  const lines: string[] = []
  const at = (depth: number, line: string) => lines.push(`${'  '.repeat(depth)}${line}`)
  // the work's fields are at depth 3 (rdf:RDF 1, cc:Work 2)
  const text = (name: string, value: string, depth = 3) =>
    at(depth, `<dc:${name}>${xmlText(value)}</dc:${name}>`)
  const agent = (name: string, depth: number) => {
    at(depth, '<cc:Agent>')
    text('title', name, depth + 1)
    at(depth, '</cc:Agent>')
  }
  const list = (name: string, kind: 'Bag' | 'Seq', items: string[], agents: boolean) => {
    at(3, `<dc:${name}>`)
    at(4, `<rdf:${kind}>`)
    for (const item of items) {
      if (!agents) {
        at(5, `<rdf:li>${xmlText(item)}</rdf:li>`)
        continue
      }
      at(5, '<rdf:li>')
      agent(item, 6)
      at(5, '</rdf:li>')
    }
    at(4, `</rdf:${kind}>`)
    at(3, `</dc:${name}>`)
  }
  at(1, `<rdf:RDF xmlns:rdf="${RDF_NS}" xmlns:cc="${CC_NS}" xmlns:dc="${DC_NS}">`)
  at(2, '<cc:Work rdf:about="">')
  if (meta.title) text('title', meta.title)
  if (meta.description) text('description', meta.description)
  if (meta.keywords) list('subject', 'Bag', meta.keywords, false)
  if (meta.authors)
    list(
      'creator',
      'Seq',
      meta.authors.map((a) => a.name),
      true,
    )
  const rights = meta.license ?? meta.licenseText
  if (rights) {
    at(3, '<dc:rights>')
    agent(rights, 4)
    at(3, '</dc:rights>')
  }
  if (meta.source) text('source', meta.source)
  for (const tag of meta.language ?? []) text('language', tag)
  at(2, '</cc:Work>')
  at(1, '</rdf:RDF>')
  return `<metadata>\n${lines.map((line) => `  ${line}`).join('\n')}\n  </metadata>`
}

const childrenOf = (element: Element, ns: string, name: string): Element[] =>
  Array.from(element.children).filter((c) => c.namespaceURI === ns && c.localName === name)

/** A value node's text: its `cc:Agent`'s `dc:title`, else its own text. */
const textOf = (e: Element) =>
  (
    childrenOf(e, CC_NS, 'Agent').flatMap((agent) => childrenOf(agent, DC_NS, 'title'))[0]
      ?.textContent ?? e.textContent
  )?.trim() ?? ''

const containerOf = (element: Element): Element | undefined =>
  ['Bag', 'Seq', 'Alt'].flatMap((kind) => childrenOf(element, RDF_NS, kind))[0]

/**
 * The nodes that hold a Dublin Core element's values, each with one: an RDF container's
 * items, else the element itself.
 */
function valueNodes(element: Element): { nodes: Element[]; container: boolean } {
  const container = containerOf(element)
  if (!container) return { nodes: textOf(element) ? [element] : [], container: false }
  return { nodes: childrenOf(container, RDF_NS, 'li').filter(textOf), container: true }
}

const isDefault = (e: Element) => e.getAttributeNS(XML_NS, 'lang') === 'x-default'

/**
 * What the reader takes from a work, as the nodes holding it (takeWorkDublinCore cuts the
 * same ones): a field of one value takes the first element's item with
 * `xml:lang="x-default"`, else its first item; a list takes every item.
 */
function takenFrom(work: Element | undefined) {
  const all = (name: string) => (work ? childrenOf(work, DC_NS, name).map(valueNodes) : [])
  const first = (name: string) => {
    const nodes = all(name).find((v) => v.nodes.length)?.nodes ?? []
    return nodes.find(isDefault) ?? nodes[0]
  }
  const rights = first('rights')
  const license = work && !rights ? childrenOf(work, CC_NS, 'license')[0] : undefined
  return {
    title: first('title'),
    description: first('description'),
    subject: all('subject'),
    creator: all('creator'),
    rights,
    license: license?.getAttributeNS(RDF_NS, 'resource')?.trim() ? license : undefined,
    source: first('source'),
    language: all('language').flatMap((v) => v.nodes),
  }
}

/**
 * The metadata of a parsed SVG root: its `<metadata>` › `rdf:RDF` › `cc:Work` about the
 * document (`rdf:about=""` or none, else the first work), and a plain `<title>` and `<desc>`
 * for a title and description it lacks. `work` is the `cc:Work` read (takeDublinCore).
 */
export function readDublinCore(root: Element): { info?: Metadata; work?: Element } {
  const works = childrenOf(root, SVG_NS, 'metadata')
    .flatMap((metadata) => childrenOf(metadata, RDF_NS, 'RDF'))
    .flatMap((rdf) => childrenOf(rdf, CC_NS, 'Work'))
  const work: Element | undefined =
    works.find((w) => !w.getAttributeNS(RDF_NS, 'about')) ?? works[0]
  const taken = takenFrom(work)
  const raw: Record<string, unknown> = {}
  const text = (node: Element | undefined) => (node ? textOf(node) : undefined)
  const listed = (values: ReturnType<typeof valueNodes>[], split: (s: string) => string[]) =>
    values.flatMap((v) => (v.container ? v.nodes.map(textOf) : v.nodes.map(textOf).flatMap(split)))
  const plain = (name: string) => childrenOf(root, SVG_NS, name)[0]?.textContent?.trim()
  raw.title = text(taken.title) ?? plain('title')
  raw.description = text(taken.description) ?? plain('desc')
  raw.keywords = listed(taken.subject, splitKeywords)
  raw.authors = listed(taken.creator, splitNames).map((name) => ({ name }))
  const rights = text(taken.rights)
  if (rights) raw[isSpdxExpression(rights) ? 'license' : 'licenseText'] = rights
  else raw.licenseText = taken.license?.getAttributeNS(RDF_NS, 'resource')?.trim()
  raw.source = text(taken.source)
  raw.language = taken.language.map(textOf)
  // the common limits; a language that is not a tag is dropped
  const read = readMetadata(raw)
  const info = isEmptyMetadata(read) ? undefined : cleanMetadata(read)
  return { ...(info ? { info } : {}), ...(work ? { work } : {}) }
}

/** The work's Dublin Core elements the reader takes (and the writer writes). */
const READ_FIELDS = ['title', 'description', 'subject', 'creator', 'rights', 'source', 'language']

/** `element` out of its parent, with the blank text before it (its line). */
function cut(element: Element) {
  const before = element.previousSibling
  if (before?.nodeType === 3 && !before.textContent?.trim()) before.remove()
  element.remove()
}

const isEmpty = (element: Element) => !element.children.length && !element.textContent?.trim()

/** Whether `element` has an attribute but namespace declarations and those `skip` names. */
const hasOwnAttribute = (element: Element, skip: (a: Attr) => boolean) =>
  Array.from(element.attributes).some((a) => a.namespaceURI !== XMLNS_NS && !skip(a))

/**
 * Takes a read work's Dublin Core out of its `<metadata>` (docs/spec/svg-editor.md, File
 * format, Info): the values the reader takes go (a `cc:license` only when it gave the
 * license text), and a read field left with none (or empty, without an attribute but
 * `xml:lang`); the rest (another alternative with its `xml:lang`, the work's other fields,
 * its own attributes) stays as an `rdf:Description` with the work's attributes, about the
 * same resource, so a writer's `cc:Work` is the only one about the document. A work,
 * `rdf:RDF` or `<metadata>` left empty goes; everything else stays.
 */
export function takeWorkDublinCore(work: Element): void {
  const taken = takenFrom(work)
  const nodes = [
    taken.title,
    taken.description,
    ...taken.subject.flatMap((v) => v.nodes),
    ...taken.creator.flatMap((v) => v.nodes),
    taken.rights,
    taken.license,
    taken.source,
    ...taken.language,
  ]
  for (const node of nodes) if (node) cut(node)
  const isLang = (a: Attr) => a.namespaceURI === XML_NS && a.localName === 'lang'
  const holdsNothing = (e: Element) => isEmpty(e) && !hasOwnAttribute(e, isLang)
  for (const child of Array.from(work.children)) {
    if (child.namespaceURI !== DC_NS || !READ_FIELDS.includes(child.localName)) continue
    const container = containerOf(child)
    if (container ? childrenOf(container, RDF_NS, 'li').every(holdsNothing) : holdsNothing(child))
      cut(child)
  }
  const about = (a: Attr) => a.namespaceURI === RDF_NS && a.localName === 'about'
  if (!isEmpty(work) || hasOwnAttribute(work, about)) {
    const prefix = work.lookupPrefix(RDF_NS)
    const rest = work.ownerDocument.createElementNS(
      RDF_NS,
      prefix ? `${prefix}:Description` : 'Description',
    )
    for (const attribute of Array.from(work.attributes))
      rest.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value)
    while (work.firstChild) rest.appendChild(work.firstChild)
    work.replaceWith(rest)
    return
  }
  // the work, then its rdf:RDF and <metadata> when nothing is left in them
  const root = work.ownerDocument.documentElement
  let element: Element | null = work
  while (element && element !== root && isEmpty(element)) {
    const parent: Element | null = element.parentElement
    cut(element)
    element = parent
  }
}
