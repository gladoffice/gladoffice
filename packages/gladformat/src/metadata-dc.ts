// SPDX-License-Identifier: Apache-2.0
/**
 * The common metadata as Dublin Core RDF in an SVG's `<metadata>`, the form Inkscape writes
 * and reads (docs/format/README.md, Common metadata, In other formats; docs/spec/svg-editor.md,
 * File format, Info): the writer every SVG export shares and the reader of a parsed SVG root.
 * The reader takes text content only, so nothing of the markup reaches a page. DOM-free: the
 * reader walks an element the caller parsed.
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

/** The values of a Dublin Core element: an RDF container's items, else its own value. */
function values(element: Element): { items: string[]; container: boolean } {
  const agentOrText = (e: Element) =>
    (
      childrenOf(e, CC_NS, 'Agent').flatMap((agent) => childrenOf(agent, DC_NS, 'title'))[0]
        ?.textContent ?? e.textContent
    )?.trim() ?? ''
  const container = ['Bag', 'Seq', 'Alt'].flatMap((kind) => childrenOf(element, RDF_NS, kind))[0]
  if (!container) return { items: [agentOrText(element)].filter(Boolean), container: false }
  const items = childrenOf(container, RDF_NS, 'li').map(agentOrText).filter(Boolean)
  return { items, container: true }
}

/**
 * The metadata of a parsed SVG root: its `<metadata>` › `rdf:RDF` › `cc:Work`, and a plain
 * `<title>` and `<desc>` for a title and description it lacks. `element` is the `<metadata>`
 * the work came from.
 */
export function readDublinCore(root: Element): { info?: Metadata; element?: Element } {
  let work: Element | undefined
  let element: Element | undefined
  for (const metadata of childrenOf(root, SVG_NS, 'metadata')) {
    work = childrenOf(metadata, RDF_NS, 'RDF').flatMap((rdf) => childrenOf(rdf, CC_NS, 'Work'))[0]
    if (work) {
      element = metadata
      break
    }
  }
  const raw: Record<string, unknown> = {}
  const all = (name: string) => (work ? childrenOf(work, DC_NS, name).map(values) : [])
  const first = (name: string) => all(name).flatMap((v) => v.items)[0]
  const listed = (name: string, split: (s: string) => string[]) =>
    all(name).flatMap((v) => (v.container ? v.items : v.items.flatMap(split)))
  const plain = (name: string) => childrenOf(root, SVG_NS, name)[0]?.textContent?.trim()
  raw.title = first('title') ?? plain('title')
  raw.description = first('description') ?? plain('desc')
  raw.keywords = listed('subject', splitKeywords)
  raw.authors = listed('creator', splitNames).map((name) => ({ name }))
  const rights = first('rights')
  if (rights) raw[isSpdxExpression(rights) ? 'license' : 'licenseText'] = rights
  else
    raw.licenseText = work
      ? childrenOf(work, CC_NS, 'license')[0]?.getAttributeNS(RDF_NS, 'resource')?.trim()
      : undefined
  raw.source = first('source')
  raw.language = all('language').flatMap((v) => v.items)
  // the common limits; a language that is not a tag is dropped
  const read = readMetadata(raw)
  const info = isEmptyMetadata(read) ? undefined : cleanMetadata(read)
  return { ...(info ? { info } : {}), ...(element ? { element } : {}) }
}
