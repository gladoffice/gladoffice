// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Node as PmNode } from '@tiptap/pm/model'
import type { StyleInfo } from '@gladoffice/docx-engine'

export interface HeadingRef {
  text: string
  level: number
  /** top-level position of the heading node */
  pos: number
}

/** Paragraph-style lookup that resolves the heading level a style confers (never written back on save) */
export type HeadingStyles = ReadonlyMap<
  string,
  Pick<StyleInfo, 'headingLevel' | 'headingOutlineOff'>
>

/** Node types that can be a heading without being a docHeading */
const HEADING_CAPABLE: Record<string, true> = { docParagraph: true, docListItem: true }

/** The words a reader sees: without hidden text (w:vanish, its style's included). */
export function visibleText(node: PmNode): string {
  let text = ''
  node.descendants((child) => {
    if (child.isLeaf && !child.marks.some((mark) => mark.attrs.vanish)) text += child.textContent
  })
  return text
}

/**
 * Single heading predicate shared by TOC, nav pane and TOC page backfill (document order).
 *
 * A paragraph is a heading as a docHeading node, or through its paragraph style:
 * Word's numbered headings keep their numbering in the style (w:pPr/w:numPr → the
 * multilevel list definition), so the parser classifies those paragraphs as list
 * items — Word still lists them in its navigation pane and the TOC, and so does
 * this predicate when the caller supplies the document's styles.
 */
export function collectHeadings(
  doc: PmNode,
  styles?: HeadingStyles,
  /** keep blank headings (the navigation pane lists a just-inserted one), but not hidden ones */
  includeEmpty = false,
): HeadingRef[] {
  const out: HeadingRef[] = []
  const add = (node: PmNode, level: number, pos: number) => {
    const text = visibleText(node)
    if (text.trim() || (includeEmpty && !node.textContent.trim())) out.push({ text, level, pos })
  }
  doc.forEach((node, offset) => {
    if (node.type.name === 'docHeading') return add(node, Number(node.attrs.level) || 1, offset)
    if (!styles || HEADING_CAPABLE[node.type.name] !== true) return
    const styleId = typeof node.attrs?.styleId === 'string' ? node.attrs.styleId : ''
    const style = styleId ? styles.get(styleId) : undefined
    // w:outlineLvl 9 on the style means body text even when a basedOn ancestor is a heading
    if (!style?.headingLevel || style.headingOutlineOff) return
    add(node, style.headingLevel, offset)
  })
  return out
}
