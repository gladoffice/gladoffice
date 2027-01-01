// SPDX-License-Identifier: Apache-2.0
// The note marks that stand in the text now, for the note areas and the pagination
// (docs-word-fidelity.md, section 5).
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Block } from '@gladoffice/docx-engine'
import { noteRefsOf } from '@gladoffice/docs-core/editor/extensions/note-numbers'
import {
  revisionHiddenIn,
  type RevisionDisplayMode,
} from '@gladoffice/docs-core/editor/revision-view'
import { cachedByDoc } from './doc-cache'

export function createNoteMarks(
  editor: Editor,
  readBlocks: () => Map<number, Block>,
  sections: { textSections: () => readonly unknown[]; sectionEnds: () => ReadonlySet<Node | null> },
  view: () => RevisionDisplayMode,
) {
  /** a note goes with its mark where the view hides the mark's tracked change */
  const shown = (node: PmNode) =>
    !node.marks.some(
      ({ type: { name } }) => (name === 'ins' || name === 'del') && revisionHiddenIn(view(), name),
    )
  /** whether the view hides a whole row, cell or block, with the marks in it */
  const gone = ({ attrs }: PmNode) => {
    const kind = (attrs.rowRevision ?? attrs.cellRevision ?? attrs.blockRevision)?.kind
    return !!kind && revisionHiddenIn(view(), kind)
  }
  let inText: {
    doc: PmNode
    read: Map<number, Block>
    mode: RevisionDisplayMode
    marks: Map<string, PmNode | null>
  } | null = null
  /** the notes marked in the text, in its order: their marks, null for one in a kept block */
  const marked = () => {
    const { doc } = editor.state
    const read = readBlocks()
    const mode = view()
    if (inText?.doc === doc && inText.read === read && inText.mode === mode) return inText.marks
    const marks = new Map<string, PmNode | null>()
    const kept = (block: Parameters<typeof noteRefsOf>[0] | undefined) => {
      for (const { kind, id } of block ? noteRefsOf(block) : []) marks.set(`${kind}:${id}`, null)
    }
    doc.descendants((node) => {
      const { attrs, type } = node
      if (gone(node)) return false
      if (type.name === 'docNoteRef') {
        if (shown(node)) marks.set(`${attrs.kind}:${attrs.id}`, node)
      } else if (type.name === 'docProtected') kept(read.get(attrs.docxIndex))
      else if (type.name === 'docNestedTable') kept({ table: attrs.model })
    })
    inText = { doc, read, mode, marks }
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

  const footnotesIn = (block: Parameters<typeof noteRefsOf>[0]) =>
    noteRefsOf(block).flatMap(({ kind, id }) => (kind === 'footnote' ? [id] : []))
  const keptIds = cachedByDoc(footnotesIn)
  const none: string[] = []
  // one list for each text and view: the measured notes hang on it (document-layout)
  const idsByView: Partial<Record<RevisionDisplayMode, (block: PmNode) => string[]>> = {}
  const idsNow = () =>
    (idsByView[view()] ??= cachedByDoc((block) => {
      const ids: string[] = []
      if (gone(block)) return ids
      block.descendants((node) => {
        const { type, attrs } = node
        if (gone(node)) return false
        if (type.name === 'docNoteRef' && attrs.kind === 'footnote' && shown(node))
          ids.push(attrs.id)
        if (type.name === 'docNestedTable') ids.push(...footnotesIn({ table: attrs.model }))
        return true
      })
      return ids
    }))
  /** the footnotes a block refers to: by its current marks, a kept block's as read */
  const footnoteIdsOf = (docxIndex: number | undefined, el: HTMLElement | undefined): string[] => {
    if (el) {
      // the line of an anchored drawing (.doc-anchor-line) is a widget, without a node
      const { node } = (el as HTMLElement & { pmViewDesc: { node?: PmNode } }).pmViewDesc
      if (node && node.type.name !== 'docProtected') return idsNow()(node)
    }
    const block = docxIndex === undefined ? undefined : readBlocks().get(docxIndex)
    return block ? keptIds(block) : none
  }

  return { marked, footnoteIdsOf, sectionOf }
}
