// SPDX-License-Identifier: Apache-2.0
// The XML reader and writer of @gladoffice/gladformat, with malformed XML reported as a
// GladdocError (code `xml`, the entry as its path).
import {
  parseFragment as parseFragmentWith,
  parseXml as parseXmlWith,
  type XEl,
  type XmlFail,
} from '@gladoffice/gladformat'
import { GladdocError } from './errors'
import { KNOWN_NAMESPACES } from './known'

export {
  XML_DECL,
  attr,
  delAttr,
  el,
  kidsEl,
  onlyAttrs,
  prettyXml,
  serializeXml,
  setAttr,
  textOf,
  tx,
  walk,
  type XEl,
  type XNode,
} from '@gladoffice/gladformat'

export const xmlFail: XmlFail = (message, where) => {
  throw new GladdocError('xml', message, where)
}
export const parseXml = (src: string, where = 'xml'): XEl => parseXmlWith(src, where, xmlFail)
export const parseFragment = (xml: string, where?: string): XEl[] =>
  parseFragmentWith(xml, where, xmlFail)

/** the prefixes `e`'s markup uses that no declaration in scope covers (`xml` and `xmlns` are always bound) */
function unbound(e: XEl, scope: ReadonlySet<string>, out: Set<string>): void {
  let here = scope
  if (e.attrs.some(([k]) => k.startsWith('xmlns:'))) {
    const own = new Set(scope)
    for (const [k] of e.attrs) if (k.startsWith('xmlns:')) own.add(k.slice(6))
    here = own
  }
  const use = (name: string) => {
    const i = name.indexOf(':')
    const prefix = i > 0 ? name.slice(0, i) : ''
    if (prefix && prefix !== 'xml' && prefix !== 'xmlns' && !here.has(prefix)) out.add(prefix)
  }
  use(e.name)
  for (const [k] of e.attrs) use(k)
  for (const k of e.kids) if (k.t === 'el') unbound(k, here, out)
}

/**
 * Declare on the root of `part` every namespace prefix its markup uses and nothing declares,
 * from the table of Word's own prefixes (a hand-written file may declare only `w`, and the
 * decoder writes `r:id` for a hyperlink). A prefix the table does not know cannot be
 * repaired: the error names it and says where to declare it.
 */
export function declareNamespaces(root: XEl, part: string): void {
  const used = new Set<string>()
  unbound(root, new Set(), used)
  for (const prefix of [...used].sort()) {
    const uri = KNOWN_NAMESPACES[prefix]
    if (!uri)
      throw new GladdocError(
        'xml',
        `the prefix "${prefix}" is used in ${part} but no namespace is declared for it: add ["xmlns:${prefix}", "<namespace URI>"] to the root attrs of ${part} in document.json`,
        'document.json',
      )
    root.attrs.push([`xmlns:${prefix}`, uri])
  }
}
