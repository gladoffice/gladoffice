// SPDX-License-Identifier: Apache-2.0
export interface XmlNode {
  /** the local name */
  name: string
  attrs: Record<string, string>
  children: (XmlNode | string)[]
}

/** XML as a tree under a `#root` node; forgiving: an unmatched end tag closes what it can */
export function parseXmlTree(
  xml: string,
  syntax: {
    /** Captures CDATA, end name, start name, attributes, self-closing slash and text, in order. */
    token: RegExp
    localName(name: string): string
    attributes(source: string): Record<string, string>
    text(source: string): string | undefined
  },
): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [] }
  const stack = [root]
  for (const m of xml.matchAll(syntax.token)) {
    const top = stack[stack.length - 1]!
    if (m[1] !== undefined) top.children.push(m[1])
    else if (m[2]) {
      const name = syntax.localName(m[2])
      for (let i = stack.length - 1; i > 0; i--)
        if (stack[i]!.name === name) {
          stack.length = i
          break
        }
    } else if (m[3]) {
      const node: XmlNode = {
        name: syntax.localName(m[3]),
        attrs: syntax.attributes(m[4] ?? ''),
        children: [],
      }
      top.children.push(node)
      if (!m[5]) stack.push(node)
    } else if (m[6]) {
      const text = syntax.text(m[6])
      if (text !== undefined) top.children.push(text)
    }
  }
  return root
}

export const elements = (node: XmlNode): XmlNode[] =>
  node.children.filter((c): c is XmlNode => typeof c !== 'string')
