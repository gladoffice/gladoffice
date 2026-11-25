// SPDX-License-Identifier: Apache-2.0
// @gladoffice/gladformat's XML with malformed XML reported as a GladsheetError, line ends
// normalised as every XML parser does (a literal CR LF is one LF; `&#13;` stays), and the
// one-line form of an element that `#x` lines and style records use.
import {
  parseXml as parseXmlWith,
  serializeXml,
  type XEl,
  type XmlFail,
} from '@gladoffice/gladformat'
import { GladsheetError } from './errors'

const xmlFail: XmlFail = (message, where) => {
  throw new GladsheetError('xml', message, where)
}

export const parseXml = (src: string, where: string): XEl =>
  parseXmlWith(src.replace(/\r\n?/g, '\n'), where, xmlFail)

/** an element as one line: line breaks in text become character references */
export const flat = (e: XEl): string => serializeXml(e).replace(/\n/g, '&#10;')

/** the start tag of an element, namespaces and all */
export const startTag = (e: XEl): string =>
  '<' + e.name + flat({ t: 'el', name: 'x', attrs: e.attrs, kids: [] }).slice(2, -2) + '>'
