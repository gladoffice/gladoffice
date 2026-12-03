// SPDX-License-Identifier: Apache-2.0
/**
 * The drawing's Info, the common metadata (docs/format/README.md, Common metadata;
 * docs/spec/svg-editor.md, File format, Info): the model's `info` block (glad-svg 1.1) and
 * the same metadata as Dublin Core RDF in the markup, the form Inkscape writes and reads.
 * Dublin Core is read as data (text content only), never inserted into the page.
 */
import {
  cleanMetadata,
  isEmptyMetadata,
  isSpdxExpression,
  METADATA_FIELDS,
  readMetadata,
  splitKeywords,
  splitNames,
  type Metadata,
} from '@gladoffice/gladformat/metadata'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { trustedHtml } from '@gladoffice/platform/trusted-types'

const SVG_NS = 'http://www.w3.org/2000/svg'
const RDF_NS = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'
const CC_NS = 'http://creativecommons.org/ns#'
const DC_NS = 'http://purl.org/dc/elements/1.1/'
const AUTHOR_KEY = /\.(?!name$|role$)[^.[\]]+$/

/**
 * The model's `info`: the common fields; a key it does not define is passed to `unknown`
 * (the model warns), a malformed value to `invalid` (the model refuses it). Undefined when
 * the block holds nothing.
 */
export function readModelInfo(
  raw: unknown,
  unknown: (path: string) => void,
  invalid: (path: string) => void,
): Metadata | undefined {
  if (raw && typeof raw === 'object' && !Array.isArray(raw))
    for (const key of Object.keys(raw))
      if (!(METADATA_FIELDS as readonly string[]).includes(key)) unknown(key)
  const info = readMetadata(raw, (path) => (AUTHOR_KEY.test(path) ? unknown : invalid)(path))
  return isEmptyMetadata(info) ? undefined : cleanMetadata(info)
}

/** The model's `info` as it is written: field order, no empty value; undefined when empty. */
export const modelInfo = (info: Metadata | undefined): Metadata | undefined =>
  isEmptyMetadata(info) ? undefined : cleanMetadata(info!)

/** Text as XML element content: characters XML forbids are left out, a CR kept as one. */
const xmlText = (text: string) =>
  escapeMarkup(
    // eslint-disable-next-line no-control-regex
    text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]/g, ''),
  ).replaceAll('\r', '&#13;')

/**
 * The info as a `<metadata>` element of Dublin Core, laid out an element per line for a
 * root child (two spaces of indent); '' without info.
 */
export function dublinCoreMarkup(info: Metadata | undefined): string {
  const meta = modelInfo(info)
  if (!meta) return ''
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
 * The Info of an SVG without the editor's model: its root's `<metadata>` › `rdf:RDF` ›
 * `cc:Work`, and a plain `<title>` and `<desc>` for a title and description it lacks.
 * `element` is the `<metadata>` the work came from, left out of the drawing's kept head.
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
  const info = modelInfo(readMetadata(raw))
  return { ...(info ? { info } : {}), ...(element ? { element } : {}) }
}

/**
 * The SVG text and its Info for an import: the Dublin Core's `<metadata>` taken out of the
 * text (its info is the project's now), the text as it was when there is none.
 */
export function takeDublinCore(text: string): { text: string; info?: Metadata } {
  const document = new DOMParser().parseFromString(trustedHtml(text), 'image/svg+xml')
  if (document.querySelector('parsererror')) return { text }
  const { info, element } = readDublinCore(document.documentElement)
  if (!element) return { text, ...(info ? { info } : {}) }
  element.remove()
  return {
    text: new XMLSerializer().serializeToString(document),
    ...(info ? { info } : {}),
  }
}
