// SPDX-License-Identifier: Apache-2.0
// Which text box a patch is for, and what of the box stays around its new paragraphs
// (docs/spec/docs-source-roundtrip.md, Save fidelity).
import { splitXmlChildren, xmlSegments } from '../generate'

type Range = { start: number; end: number }

/**
 * The editor's number of each w:txbxContent: its place among those outside mc:Fallback. A VML
 * twin has the number of the box at its place in the same mc:AlternateContent (one drawing
 * may hold several boxes); -1 for a twin without one.
 */
export function boxOrdinals(xml: string, segs: readonly Range[]): number[] {
  const alternates = xmlSegments(xml, 'mc:AlternateContent', 0, xml.length)
  const fallbacks = xmlSegments(xml, 'mc:Fallback', 0, xml.length)
  let next = 0
  let group: Range | undefined
  let first = 0
  let twin = 0
  return segs.map((seg) => {
    const holds = (r: Range) => seg.start >= r.start && seg.end <= r.end
    const own = alternates.find(holds)
    if (own !== group) [group, first, twin] = [own, next, 0]
    if (!fallbacks.some(holds)) return next++
    const at = first + twin++
    return group && at < next ? at : -1
  })
}

const boxChildren = (segXml: string) =>
  splitXmlChildren(segXml.slice(segXml.indexOf('>') + 1, -'</w:txbxContent>'.length))

/** the box's own paragraphs, as the editor counts them (a table's are the table's) */
export const boxParagraphs = (segXml: string): string[] =>
  boxChildren(segXml)
    .filter((c) => c.name === 'w:p')
    .map((c) => c.xml)

/** whether every box with a patch is in `xml` with a paragraph to take it */
export function boxesFound(xml: string, byIndex: readonly unknown[]): boolean {
  const segs = xmlSegments(xml, 'w:txbxContent', 0, xml.length)
  const ordinals = boxOrdinals(xml, segs)
  const found = new Set(
    ordinals.filter((_, i) => boxParagraphs(xml.slice(segs[i]!.start, segs[i]!.end)).length),
  )
  return byIndex.every((patch, i) => !patch || found.has(i))
}

/** the box's content with `parts` for its paragraphs; its tables and controls stay in place */
export function boxContent(segXml: string, parts: readonly string[]): string {
  const last = boxParagraphs(segXml).length - 1
  let i = 0
  return boxChildren(segXml)
    .map((child) => {
      if (child.name !== 'w:p') return child.xml
      const at = i++
      return at === last ? parts.slice(at).join('') : (parts[at] ?? '')
    })
    .join('')
}
