// SPDX-License-Identifier: Apache-2.0
// Small readers and writers of XML values that the engine's files share.
import { xmlSegments } from '../generate'
import { escapeXmlAttr } from '../xml-utils'

// Word needs a direct zero to override numbering inherited from a style.
export function numPrXml({ ilvl, numId } = { ilvl: 0, numId: '0' }): string {
  return `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${escapeXmlAttr(numId)}"/></w:numPr>`
}

/**
 * The first whole `tag` element, '' without one. A tracked change (w:pPrChange, w:rPrChange,
 * w:tcPrChange, w:tblPrChange, w:trPrChange) nests an older copy of its own parent, whose
 * closing tag must not end the outer element.
 */
export function firstElement(xml: string, tag: string): string {
  const seg = xmlSegments(xml, tag, 0, xml.length)[0]
  return seg ? xml.slice(seg.start, seg.end) : ''
}

// a block content control with nothing in it (its properties stop at their own end)
export const EMPTY_SDT =
  /<w:sdt(?:\s[^>]*)?>\s*<w:sdtPr\b(?:(?!<\/w:sdtPr>)[\s\S])*<\/w:sdtPr>\s*(?:<w:sdtEndPr\s*\/>|<w:sdtEndPr>(?:(?!<\/w:sdtEndPr>)[\s\S])*<\/w:sdtEndPr>)?\s*<w:sdtContent>\s*<\/w:sdtContent>\s*<\/w:sdt>/

export function compactPageSettings(xml: string): string {
  return xml.replace(/<w:(pgSz|pgMar)\b([^>]*)>\s*<\/w:\1>/g, '<w:$1$2/>')
}
