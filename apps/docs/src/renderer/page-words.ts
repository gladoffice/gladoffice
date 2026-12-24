// SPDX-License-Identifier: Apache-2.0
// File > Export writes the page as it is drawn, without what the walk over the document left out
// and what the editor marks as its own (docs/spec/docs-export-lifecycle.md, What an export leaves out).
import type { Editor, JSONContent, TiptapEditorHTMLElement } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { exportContent } from '@gladoffice/docs-core/export-content'

/** What the editor marked (not-exported.ts), and what ProseMirror draws itself, which it cannot. */
const NOT_WRITTEN =
  '[data-not-exported], .ProseMirror-separator, .ProseMirror-gapcursor, .column-resize-handle'

/**
 * What the page draws otherwise than the export has it, each node with what is written first: for
 * one left out, nothing; for a block that does not draw its words, their lines; for a paragraph,
 * those that go on in it.
 */
export type LeftOut = Map<Node, (string | HTMLElement)[]>

export const isWritten = (node: Node, leftOut: LeftOut): boolean =>
  leftOut.get(node)?.length !== 0 && !(node instanceof Element && node.matches(NOT_WRITTEN))

/** The text nodes in an element that are written. */
const textIn = (node: Node, leftOut: LeftOut): Node[] =>
  !isWritten(node, leftOut)
    ? []
    : node instanceof Text
      ? [node]
      : [...node.childNodes].flatMap((each) => textIn(each, leftOut))

/** Whether an element has text that is written. */
export const hasWords = (node: Node, leftOut: LeftOut): boolean =>
  textIn(node, leftOut).some((text) => /\S/.test(text.nodeValue!))

const textOf = ({ text, attrs, content = [] }: JSONContent): string =>
  String(text ?? attrs?.label ?? attrs?.text ?? '') + content.map(textOf).join('')

/** How the page differs from the export of `document`, the editor's own content. */
export function leftOutOfPage(
  { view }: Editor,
  document: JSONContent,
  { leftOut: nodes, joined }: ReturnType<typeof exportContent>,
  leftOut: LeftOut = new Map(),
): LeftOut {
  const paragraphs = new Map<JSONContent, HTMLElement>()
  const drop = (node: Node) => {
    leftOut.set(node, [])
    const around = node.parentElement!
    // the marks around the last of their text go with it
    if (around.matches('span, a, strong, em, u, s, sub, sup'))
      if ([...around.childNodes].every((each) => !isWritten(each, leftOut))) drop(around)
  }

  const kept = (block: HTMLElement, node: JSONContent) => {
    // each text box has an editor of its own
    for (const box of block.querySelectorAll<TiptapEditorHTMLElement>('.ProseMirror')) {
      const content = box.editor!.getJSON()
      leftOutOfPage(box.editor!, content, exportContent(content), leftOut)
    }
    if (hasWords(block, leftOut)) return
    // words the editor does not draw, as those beside a page break
    const lines = exportContent({ type: 'doc', content: [node] }).document.content!
    if (lines.some((line) => line.content)) leftOut.set(block, lines.map(textOf))
  }

  const visit = (parent: PmNode, { content }: JSONContent, start: number) => {
    const cuts: { from: number; to: number }[] = []
    parent.forEach((node, offset, index) => {
      const from = start + offset
      const json = content![index]!
      if (node.isText) {
        if (nodes.has(json)) cuts.push({ from, to: from + node.nodeSize })
      } else if (nodes.has(json)) drop(view.nodeDOM(from)!)
      else if (node.type.name === 'docProtected') kept(view.nodeDOM(from) as HTMLElement, json)
      else {
        if (node.childCount) visit(node, json, from + 1)
        if (!joined.size || !node.isTextblock) return
        const paragraph = view.nodeDOM(from) as HTMLElement
        paragraphs.set(json, paragraph)
        const before = joined.get(json)?.map((each) => paragraphs.get(each)!)
        if (!before) return
        before.forEach(drop)
        leftOut.set(paragraph, before)
      }
    })
    if (!cuts.length) return
    for (const text of textIn(view.domAtPos(start, 0).node, leftOut)) {
      const at = view.posAtDOM(text, 0)
      if (cuts.some(({ from, to }) => at >= from && at < to)) drop(text)
    }
  }
  visit(view.state.doc, document, 0)
  return leftOut
}
