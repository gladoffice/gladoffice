// SPDX-License-Identifier: Apache-2.0
/** Strict, ordered XML trees, independent of the DOM. No external resources are resolved. */
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { unzipSync } from 'fflate'
import { decodeText } from '@gladoffice/platform/text'
import { escapeMarkup } from '@gladoffice/platform/escape'

export interface Xml {
  name: string
  attrs: Record<string, string>
  children: Xml[]
  text: string
}
export const children = (node: Xml | undefined, name: string): Xml[] =>
  node?.children.filter((n) => n.name === name) ?? []
export const child = (node: Xml | undefined, name: string): Xml | undefined =>
  children(node, name)[0]
export const value = (node: Xml | undefined, name?: string): string =>
  (name ? child(node, name)?.text : node?.text)?.trim() ?? ''
export const number = (node: Xml | undefined, name: string, fallback = 0): number => {
  const text = value(node, name)
  const n = Number(text)
  if (text && !Number.isFinite(n)) throw new Error(`MusicXML: invalid ${name}: ${text}`)
  return text ? n : fallback
}
export const descendants = (node: Xml, name: string): Xml[] =>
  node.children.flatMap((c) => [...(c.name === name ? [c] : []), ...descendants(c, name)])

/**
 * An element as XML text, for a kept element (score-model.md, Kept MusicXML elements):
 * whitespace between child elements is left out, a leaf's text is kept as written.
 */
export function xmlText(node: Xml): string {
  const attrs = Object.entries(node.attrs)
    .map(([k, v]) => ` ${k}="${escapeMarkup(v)}"`)
    .join('')
  const inner = node.children.length ? node.children.map(xmlText).join('') : escapeMarkup(node.text)
  return inner ? `<${node.name}${attrs}>${inner}</${node.name}>` : `<${node.name}${attrs}/>`
}

function validXmlCodepoint(n: number): boolean {
  return (
    n === 9 ||
    n === 10 ||
    n === 13 ||
    (n >= 0x20 && n <= 0xd7ff) ||
    (n >= 0xe000 && n <= 0xfffd) ||
    (n >= 0x10000 && n <= 0x10ffff)
  )
}

export function readXml(text: string): Xml {
  if (/<!\s*(?:ENTITY|DOCTYPE[^>]*\[)/i.test(text))
    throw new Error('MusicXML: internal DTD declarations and custom entities are not supported')
  // fast-xml-parser leaves undeclared entities unchanged; XML requires rejecting them.
  const lexical = text.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, '')
  if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/.test(lexical))
    throw new Error('MusicXML: malformed XML entity')
  for (const char of text)
    if (!validXmlCodepoint(char.codePointAt(0)!))
      throw new Error('MusicXML: malformed XML character')
  for (const match of lexical.matchAll(/&#(x[\da-fA-F]+|\d+);/g)) {
    const raw = match[1]!
    if (!validXmlCodepoint(raw.startsWith('x') ? parseInt(raw.slice(1), 16) : Number(raw)))
      throw new Error('MusicXML: malformed XML character reference')
  }
  const valid = XMLValidator.validate(text)
  if (valid !== true)
    throw new Error(`MusicXML: malformed XML at line ${valid.err.line}: ${valid.err.msg}`)
  const parsed = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: '',
    parseTagValue: false,
    trimValues: false,
    // character references (&#39;, as every export writes an apostrophe) are their characters;
    // other named entities were refused above
    htmlEntities: true,
    ignoreDeclaration: true,
    ignorePiTags: true,
  }).parse(text) as Ordered[]
  const roots = tree(parsed)
  if (roots.length !== 1) throw new Error('MusicXML: expected exactly one XML root')
  return roots[0]!
}
interface Ordered {
  [key: string]: Ordered[] | string | Record<string, string>
}
function tree(items: Ordered[]): Xml[] {
  return items.flatMap((item) => {
    const name = Object.keys(item).find((k) => k !== ':@' && !k.startsWith('#'))
    if (!name) return []
    const content = item[name] as Ordered[]
    return [
      {
        name: name.replace(/^.*:/, ''),
        attrs: (item[':@'] ?? {}) as Record<string, string>,
        children: tree(content),
        text: content.map((c) => (typeof c['#text'] === 'string' ? c['#text'] : '')).join(''),
      },
    ]
  })
}

/** An XML file's text: UTF-8, or UTF-8 or UTF-16 by its byte order mark, as XML allows. */
const xmlFileText = (bytes: Uint8Array): string =>
  decodeText(bytes)?.text ?? new TextDecoder('utf-8', { fatal: true }).decode(bytes)

export async function musicXmlText(input: Uint8Array | string): Promise<string> {
  if (typeof input === 'string') return input
  if (input[0] !== 0x50 || input[1] !== 0x4b) return xmlFileText(input)
  // the zip checks load with the first compressed MusicXML (.mxl), not with the editor's
  // first open (quality.md, Budgets); a failed load rejects the open, it never skips a check
  const [
    { assertDeclaredSizesWithinLimits, assertZipInflatesWithinLimits },
    { assertXmlPartsWithinLimit },
  ] = await Promise.all([import('@gladoffice/zip-gate'), import('@gladoffice/platform/zip-parts')])
  // an XML part no parser here could hold (docs/spec/quality.md, Malformed files)
  assertXmlPartsWithinLimit(input)
  await assertZipInflatesWithinLimits(input)
  const files = unzipSync(input)
  assertDeclaredSizesWithinLimits(
    Object.entries(files).map(([name, bytes]) => ({ name, usize: bytes.length })),
  )
  const container = files['META-INF/container.xml']
  if (!container) throw new Error('MusicXML: MXL is missing META-INF/container.xml')
  const root = readXml(new TextDecoder().decode(container))
  const roots = descendants(root, 'rootfile')
  const path = (
    roots.find((r) => r.attrs['media-type'] === 'application/vnd.recordare.musicxml+xml') ??
    roots[0]
  )?.attrs['full-path']
  if (!path || !files[path]) throw new Error('MusicXML: MXL container rootfile is missing')
  return xmlFileText(files[path])
}
