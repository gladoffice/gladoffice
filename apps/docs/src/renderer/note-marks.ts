// SPDX-License-Identifier: Apache-2.0
// The note marks that stand in the text now, for the note areas and the pagination
// (docs-word-fidelity.md, section 5).
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Block } from '@gladoffice/docx-engine'
import { noteRefsOf } from '@gladoffice/docs-core/editor/extensions/note-numbers'
import { cachedByDoc } from './doc-cache'

export function createNoteMarks(
  editor: Editor,
  readBlocks: () => Map<number, Block>,
  sections: { textSections: () => readonly unknown[]; sectionEnds: () => ReadonlySet<Node | null> },
) {
  let inText: { doc: PmNode; read: Map<number, Block>; marks: Map<string, PmNode | null> } | null =
    null
  /** the notes marked in the text, in its order: their marks, null for one in a kept block */
  const marked = () => {
    const { doc } = editor.state
    const read = readBlocks()
    if (inText?.doc === doc && inText.read === read) return inText.marks
    const marks = new Map<string, PmNode | null>()
    const kept = (block: Parameters<typeof noteRefsOf>[0] | undefined) => {
      for (const { kind, id } of block ? noteRefsOf(block) : []) marks.set(`${kind}:${id}`, null)
    }
    doc.descendants((node) => {
      const { attrs, type } = node
      if (type.name === 'docNoteRef') marks.set(`${attrs.kind}:${attrs.id}`, node)
      else if (type.name === 'docProtected') kept(read.get(attrs.docxIndex))
      else if (type.name === 'docNestedTable') kept({ table: attrs.model })
    })
    inText = { doc, read, marks }
    return marks
  }

  let drawn: { list: object; blocks: Map<Element, number> } | null = null
  const sectionOf = (el: HTMLElement | undefined) => {
    const list = sections.textSections()
    if (!el || list.length < 2) return 0
    // an element the editor made anew for the same text is not among them yet
    if (drawn?.list !== list || !drawn.blocks.has(el)) {
      const blocks = new Map<Element, number>()
      const ends = sections.sectionEnds()
      let section = 0
      for (let block = editor.view.dom.firstElementChild; block; block = block.nextElementSibling) {
        blocks.set(block, section)
        if (ends.has(block)) section++
      }
      drawn = { list, blocks }
    }
    return drawn.blocks.get(el)!
  }

  const refs = cachedByDoc((block) => {
    const ids: string[] = []
    block.descendants(({ type, attrs }) => {
      if (type.name === 'docNoteRef' && attrs.kind === 'footnote') ids.push(attrs.id)
      if (type.name === 'docNestedTable')
        for (const { kind, id } of noteRefsOf({ table: attrs.model }))
          if (kind === 'footnote') ids.push(id)
    })
    return ids
  })
  /** the footnotes a block refers to: by its current marks, a kept block's as read */
  const footnoteIdsOf = (docxIndex: number | undefined, el: HTMLElement | undefined): string[] => {
    if (el) {
      // the line of an anchored drawing (.doc-anchor-line) is a widget, without a node
      const { node } = (el as HTMLElement & { pmViewDesc: { node?: PmNode } }).pmViewDesc
      if (node && node.type.name !== 'docProtected') return refs(node)
    }
    const block = docxIndex === undefined ? undefined : readBlocks().get(docxIndex)
    return (block ? noteRefsOf(block) : []).flatMap(({ kind, id }) =>
      kind === 'footnote' ? [id] : [],
    )
  }

  return { marked, footnoteIdsOf, sectionOf }
}
