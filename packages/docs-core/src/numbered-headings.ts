// SPDX-License-Identifier: Apache-2.0
// The numbered headings of an exported document (docs/spec/docs-export-lifecycle.md).
import type { JSONContent } from '@tiptap/core'
import type { NumberingDef } from '@gladoffice/docx-engine'
import { headingLevelOf, type HeadingStyles } from './editor/headings'
import { computeListMarkerInfos, type ListItemRef } from './editor/numbering'

export interface HeadingNumbering {
  /** numId -> definition */
  defs: Map<string, NumberingDef>
  styles?: HeadingStyles
}

/** a number that `1.` does not stand for: Chinese, kana, Hangul, circled */
const EAST_ASIAN =
  /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}①-⑳㈠-㊿]/u
/** a mark with its own blank */
const FULL_WIDTH_END = /[、。，．）】]$/

/**
 * What `exportContent` returns, each list item that is a heading through its style as a heading
 * whose text begins with its number: no format has a heading in a list, and the number of a
 * chapter is part of its name.
 */
export function withNumberedHeadings(
  document: JSONContent,
  { defs, styles }: HeadingNumbering,
  /** Markdown has Arabic numbers alone: an item with a Chinese one is a paragraph that begins with it */
  labelsAsText = false,
): JSONContent {
  const items: JSONContent[] = []
  const refs: ListItemRef[] = []
  const visit = (node: JSONContent) => {
    // the paragraph a text box hangs on takes a number too
    const ref = node.type === 'docListItem' ? node.attrs : node.attrs?.strayList
    if (!ref) return node.content?.forEach(visit)
    items.push(node)
    refs.push({ numId: ref.numId ?? null, ilvl: Number(ref.ilvl) || 0 })
  }
  visit(document)
  const markers = new Map(computeListMarkerInfos(refs, defs).map((each, i) => [items[i], each]))
  const content = document.content?.map((node): JSONContent => {
    const level = headingLevelOf(node.type, node.attrs, styles)
    if (!level) {
      const { value: listValue, text: label = '' } = markers.get(node) ?? {}
      if (listValue === undefined || node.type !== 'docListItem') return node
      if (!EAST_ASIAN.test(label)) return { ...node, attrs: { ...node.attrs, listValue } }
      const listLabel = label.trim()
      // an item that came from a Markdown file has its list there
      if (!labelsAsText || node.attrs?.markdown)
        return { ...node, attrs: { ...node.attrs, listValue, listLabel } }
      const { kind: _kind, numId: _numId, ilvl: _ilvl, ...attrs } = node.attrs ?? {}
      const words = node.content ?? []
      const lead = {
        type: 'text',
        text: FULL_WIDTH_END.test(listLabel) ? listLabel : `${listLabel} `,
      }
      return { ...node, type: 'docParagraph', attrs, content: [lead, ...words] }
    }
    if (node.type === 'docHeading') return node
    const text = node.content ?? []
    const number = node.attrs?.kind !== 'bullet' && text.length && markers.get(node)?.text.trim()
    return {
      ...node,
      type: 'docHeading',
      attrs: { ...node.attrs, level },
      content: number ? [{ type: 'text', text: `${number} ` }, ...text] : text,
    }
  })
  return { ...document, content }
}
