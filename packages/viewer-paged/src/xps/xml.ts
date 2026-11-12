// SPDX-License-Identifier: Apache-2.0
/**
 * A small XML tree without a DOM, for the XPS package structure and page text in Node and
 * the browser alike (the approach of the CLI's minimal EPUB reader). Names keep their case
 * (XPS markup is case-sensitive) and lose their namespace prefix, so the Microsoft XPS and
 * OpenXPS namespaces read the same.
 */

export interface XmlNode {
  /** the local name */
  name: string
  /** attributes by their local name (`xml:lang` is `lang`) */
  attrs: Record<string, string>
  children: (XmlNode | string)[]
}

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

/** XML as a tree under a `#root` node; forgiving: an unmatched end tag closes what it can */
export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [] }
  const stack = [root]
  for (const m of xml.matchAll(TOKEN)) {
    const top = stack[stack.length - 1]!
    if (m[1] !== undefined) top.children.push(m[1])
    else if (m[2]) {
      const name = localName(m[2])
      for (let i = stack.length - 1; i > 0; i--)
        if (stack[i]!.name === name) {
          stack.length = i
          break
        }
    } else if (m[3]) {
      const node: XmlNode = { name: localName(m[3]), attrs: attributes(m[4] ?? ''), children: [] }
      top.children.push(node)
      if (!m[5]) stack.push(node)
    } else if (m[6] && m[6].trim()) top.children.push(decodeEntities(m[6]))
  }
  return root
}

export const elements = (node: XmlNode): XmlNode[] =>
  node.children.filter((c): c is XmlNode => typeof c !== 'string')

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
