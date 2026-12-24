// SPDX-License-Identifier: Apache-2.0
// The chosen entry of a legacy dropdown field (w:ddList) as text (docs/spec/docs-word-fidelity.md).
import {
  attrsOf,
  escapeXmlText,
  findChild,
  findChildren,
  xmlParser,
  type XNode,
} from '../xml-utils'

/** the result overrides the default; both are zero-based entry indices */
export function dropdownResultOf(list: XNode): string | undefined {
  const index = attrsOf(findChild(list, 'w:result') ?? findChild(list, 'w:default') ?? {})['w:val']
  const entry = findChildren(list, 'w:listEntry')[Number(index ?? 0)]
  return entry ? attrsOf(entry)['w:val'] : undefined
}

const DROPDOWN =
  /(<w:ddList(?:\s[^>]*)?>[\s\S]*?<\/w:ddList>)([\s\S]*?)(?=<w:fldChar\b[^>]*\bw:fldCharType=(?:"end"|'end')|$)/g

/** `xml` with each dropdown's entry as a w:t; the definition decides, even beside a cached result */
export function withDropdownText(xml: string): string {
  if (!xml.includes('<w:ddList')) return xml
  return xml.replace(DROPDOWN, (whole, list: string, rest: string) => {
    const chosen = dropdownResultOf((xmlParser.parse(list) as XNode[])[0]!)
    if (chosen === undefined) return whole
    const cached = /<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g
    return `<w:t>${escapeXmlText(chosen)}</w:t>${rest.replace(cached, '')}`
  })
}
