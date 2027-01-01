// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Mark, Node as PmNode } from '@tiptap/pm/model'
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
export function visibleText(node: PmNode, withDeleted = true): string {
  let text = ''
  const left = (mark: Mark) => mark.attrs.vanish || (!withDeleted && mark.type.name === 'del')
  node.descendants((child) => {
    if (child.isLeaf && !child.marks.some(left)) text += child.textContent
  })
  return text
}

/** A document's words as an export has them, paragraph by paragraph: what tells its language. */
export function exportedText(node: PmNode): string {
  const out: string[] = []
  node.descendants((child) => {
    if (child.isTextblock) out.push(visibleText(child, false))
    return !child.isTextblock
  })
  return out.join('\n')
}

/**
 * The heading level of a top-level block, undefined when it is no heading: the one question for
 * the contents, the navigation pane, the exports, the assistant and the CLI.
 *
 * A paragraph is a heading as a docHeading node, or through its paragraph style:
 * Word's numbered headings keep their numbering in the style (w:pPr/w:numPr → the
 * multilevel list definition), so the parser classifies those paragraphs as list
 * items — Word still lists them in its navigation pane and the TOC. So it does a numbered
 * paragraph with a w:outlineLvl of its own.
 */
export function headingLevelOf(
  type: string | undefined,
  attrs: Record<string, unknown> | undefined,
  styles: HeadingStyles | undefined,
): number | undefined {
  if (type === 'docHeading') return Number(attrs?.level) || 1
  if (HEADING_CAPABLE[type ?? ''] !== true) return undefined
  // a numbered paragraph's own level wins over its style's
  if (typeof attrs?.outlineLevel === 'number') return attrs.outlineLevel || undefined
  const style = styles?.get(String(attrs?.styleId))
  // w:outlineLvl 9 on the style means body text even when a basedOn ancestor is a heading
  return style?.headingOutlineOff ? undefined : style?.headingLevel
}

/** What a list item keeps of its paragraph's own w:outlineLvl: a level, or 0 for body text (9). */
export function ownOutlineLevel(rawPPr = ''): { outlineLevel: number } | undefined {
  // the properties before a tracked change stand last
  const own = /<w:outlineLvl\s[^>]*w:val="(\d+)"/.exec(rawPPr.split('<w:pPrChange')[0]!)
  return own ? { outlineLevel: (Number(own[1]) + 1) % 10 } : undefined
}

/** The level a heading is written with: Word has nine, HTML and Markdown six. */
export const writtenLevel = (level: unknown): number => Math.min(Math.max(Number(level) || 1, 1), 6)

/** The heading level of a drawn block: an h1 to h6, or a numbered heading (list-numbering.ts). */
export const shownHeadingLevel = (el: Element): number =>
  Number(/^H([1-6])$/i.exec(el.tagName)?.[1] ?? el.getAttribute('aria-level'))

/** The document's headings, in order. */
export function collectHeadings(
  doc: PmNode,
  styles?: HeadingStyles,
  /** keep blank headings (the navigation pane lists a just-inserted one), but not hidden ones */
  includeEmpty = false,
): HeadingRef[] {
  const out: HeadingRef[] = []
  doc.forEach((node, pos) => {
    const level = headingLevelOf(node.type.name, node.attrs, styles)
    if (!level) return
    const text = visibleText(node)
    if (text.trim() || (includeEmpty && !node.textContent.trim())) out.push({ text, level, pos })
  })
  return out
}
