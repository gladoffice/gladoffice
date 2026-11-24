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
  type XText,
} from '@gladoffice/gladformat'

export const xmlFail: XmlFail = (message, where) => {
  throw new GladdocError('xml', message, where)
}
export const parseXml = (src: string, where = 'xml'): XEl => parseXmlWith(src, where, xmlFail)
export const parseFragment = (xml: string, where?: string): XEl[] =>
  parseFragmentWith(xml, where, xmlFail)
