// SPDX-License-Identifier: Apache-2.0
/**
 * A small XML tree without a DOM, for the XPS package structure and page text in Node and
 * the browser alike (the approach of the CLI's minimal EPUB reader). Names keep their case
 * (XPS markup is case-sensitive) and lose their namespace prefix, so the Microsoft XPS and
 * OpenXPS namespaces read the same.
 */

import { elements, parseXmlTree, type XmlNode } from '../xml-tree'

export { elements, type XmlNode }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] !== '#') return ENTITIES[ref] ?? whole
    const code =
      ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : Number(ref.slice(1))
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })
}

const localName = (name: string) => name.slice(name.indexOf(':') + 1)

function attributes(source: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of source.matchAll(/([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
    out[localName(m[1]!)] = decodeEntities(m[2] ?? m[3] ?? '')
  return out
}

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/\s*([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g

const syntax = {
  token: TOKEN,
  localName,
  attributes,
  text: (s: string) => (s.trim() ? decodeEntities(s) : undefined),
}

export const parseXml = (xml: string): XmlNode => parseXmlTree(xml, syntax)

/** every element under `node` named `name`, in document order */
export function descendants(node: XmlNode, name: string, out: XmlNode[] = []): XmlNode[] {
  for (const c of elements(node)) {
    if (c.name === name) out.push(c)
    descendants(c, name, out)
  }
  return out
}

/** bytes as text: UTF-8, or UTF-16 with its byte order mark */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  return new TextDecoder().decode(bytes)
}
