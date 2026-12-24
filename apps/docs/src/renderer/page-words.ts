// SPDX-License-Identifier: Apache-2.0
// File > Export writes the page's look, but the words the walk over the document chose
// (docs/spec/docs-export-lifecycle.md, What an export leaves out).
import type { JSONContent } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'

const CHROME = new Set([
  'ProseMirror-widget',
  'ProseMirror-separator',
  // the stored page number, where the layout's own stands beside it (layout-field-decos)
  'doc-field-cached',
  // an equation's tokens, drawn as MathML beside them
  'doc-formula-has-math',
  'doc-formula-edit',
  'doc-xe-mark',
  'doc-anchor-strut',
  'doc-protected-sectbreak',
  'box-resize-handle',
])
/** Drawn beside the document, and yet of the page: a header's floating pictures, a page number. */
const KEPT_WIDGETS = /\b(?:page-float-host|doc-field-result)\b/

/** The editor's own on the page, besides the labels and handles left out as no words of the walk. */
export const isChrome = (el: Element): boolean =>
  !KEPT_WIDGETS.test(el.className) && [...el.classList].some((name) => CHROME.has(name))

/** A picture's own text, and a contents line's leader. */
const NO_WORDS = '.ProseMirror-widget, .doc-toc-dots, svg, math'

/** The text nodes and note marks drawn in an element. */
function drawnWords(root: Node): (Text | HTMLElement)[] {
  if (root instanceof Text) return [root]
  if (!(root instanceof HTMLElement) || isChrome(root) || root.matches(NO_WORDS)) return []
  return root.dataset.noteRef === undefined ? [...root.childNodes].flatMap(drawnWords) : [root]
}

const bare = (text: string) => text.replace(/\s+/g, '')
const noteKey = (kind?: string, id?: string) => `\u0000${kind}-${id}\u0000`

type NoteText = (kind: string, id: string, label: string) => string

/** The text of what the walk wrote, a note mark as `mark` has it. */
function textOf({ type, text, attrs = {}, content = [] }: JSONContent, mark: NoteText): string {
  if (type === 'docNoteRef') return mark(attrs.kind, attrs.id, attrs.label)
  const own = String(text ?? attrs.base ?? attrs.text ?? '')
  return own + content.map((each) => textOf(each, mark)).join('')
}

/**
 * The page's nodes an export does not write, with the lines it writes instead. A block the editor
 * keeps whole is drawn from its model, with labels, handles and deleted text among the words: of
 * its text, the pieces that make up what the walk wrote for it stay. A drawing without those words
 * gives way to them.
 */
export function leftOutOfPage(
  view: EditorView,
  document: JSONContent,
  written: Map<JSONContent, JSONContent[]>,
): Map<Node, string[]> {
  const leftOut = new Map<Node, string[]>()
  const drop = (node: Node) => {
    leftOut.set(node, [])
    const around = node.parentElement!
    // the marks around the last of their text go with it
    if (around.matches('span, a, strong, em, u, s, sub, sup'))
      if ([...around.childNodes].every((each) => leftOut.has(each))) drop(around)
  }

  const kept = (element: Node, wrote: JSONContent[]) => {
    const drawn = drawnWords(element).map((node) => {
      const { noteKind, noteRef } = node instanceof HTMLElement ? node.dataset : {}
      const text = noteRef === undefined ? bare(node.textContent!) : noteKey(noteKind, noteRef)
      return { node, text }
    })
    // a box beside its line is drawn before it
    for (const lines of [wrote, [...wrote.slice(1), ...wrote.slice(0, 1)]]) {
      const words = lines.map((line) => bare(textOf(line, noteKey))).join('')
      // how much of the words the first pieces can make up
      const reached = [new Set([0])]
      for (const { text } of drawn) {
        const before = reached.at(-1)!
        const taken = [...before].filter((at) => text && words.startsWith(text, at))
        reached.push(new Set([...before, ...taken.map((at) => at + text.length)]))
      }
      let end = words.length
      if (!reached.at(-1)!.has(end)) continue
      for (let i = drawn.length - 1; i >= 0; i--) {
        const { node, text } = drawn[i]!
        const start = end - text.length
        if (text && reached[i]!.has(start) && words.startsWith(text, start)) end = start
        else if (text) drop(node)
      }
      return
    }
    leftOut.set(
      element,
      wrote.map((line) => textOf(line, (_kind, _id, label) => label)),
    )
  }

  const visit = (parent: PmNode, { content }: JSONContent, start: number) => {
    const cuts: { from: number; to: number }[] = []
    parent.forEach((node, offset, index) => {
      const from = start + offset
      const wrote = written.get(content![index]!)
      if (node.isText) {
        if (wrote) cuts.push({ from, to: from + node.nodeSize })
        return
      }
      const element = view.nodeDOM(from)
      if (wrote && !wrote.length) drop(element!)
      else if (wrote || (node.type.name === 'docProtected' && !node.attrs.formulaDisplay))
        kept(element!, wrote ?? [])
      else if (node.childCount) visit(node, content![index]!, from + 1)
    })
    if (!cuts.length) return
    for (const node of drawnWords(view.domAtPos(start, 0).node)) {
      const at = view.posAtDOM(node, 0)
      if (node instanceof Text && cuts.some(({ from, to }) => at >= from && at < to)) drop(node)
    }
  }
  visit(view.state.doc, document, 0)
  return leftOut
}
