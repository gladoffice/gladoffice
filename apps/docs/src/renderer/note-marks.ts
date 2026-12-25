// SPDX-License-Identifier: Apache-2.0
// The note marks that stand in the text now, for the note areas and the pagination
// (docs-word-fidelity.md, section 5).
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Block, Run } from '@gladoffice/docx-engine'
import { footnoteMarks } from '@gladoffice/docs-core/pagination'

/** the note references of a block that is drawn as read, or of a table in a cell */
function noteRefsOf({ runs = [], table }: Pick<Block, 'runs' | 'table'>) {
  const all: Run[] = [...runs]
  const walk = (inner: typeof table): void => {
    for (const cell of inner?.rows.flat() ?? []) {
      for (const p of cell.richParas ?? []) all.push(...p.runs)
      cell.nestedTables?.forEach(walk)
    }
  }
  walk(table)
  return all.flatMap(({ noteRef }) => noteRef ?? [])
}

export function createNoteMarks(
  editor: Editor,
  readBlocks: () => Map<number, Block>,
  sections: { textSections: () => object; sectionEnds: () => ReadonlySet<Node | null> },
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

  let drawn: { list: object; blocks: Map<Element, { section: number; notes: string[] }> } | null =
    null
  /** the footnotes a block draws, and its section. One search serves all blocks, as thousands
   *  ask after each keystroke. */
  const drawnBlock = (el: HTMLElement) => {
    // anew for each state of the text
    const list = sections.textSections()
    // an element the editor made anew for the same text is not among them yet
    if (drawn?.list !== list || !drawn.blocks.has(el)) {
      const blocks: NonNullable<typeof drawn>['blocks'] = new Map()
      const ends = sections.sectionEnds()
      let section = 0
      let block: Element | null = el.parentElement?.firstElementChild ?? el
      for (; block; block = block.nextElementSibling) {
        blocks.set(block, { section, notes: [] })
        if (ends.has(block)) section++
      }
      for (const mark of footnoteMarks(el.parentElement ?? el)) {
        let around: Element | null = mark
        while (around && !blocks.has(around)) around = around.parentElement
        if (around) blocks.get(around)!.notes.push(mark.dataset.noteRef!)
      }
      drawn = { list, blocks }
    }
    return drawn.blocks.get(el)!
  }

  /** the footnotes a block refers to: by the marks it draws now, a kept block's as read */
  const footnoteIdsOf = (docxIndex: number | undefined, el: HTMLElement | undefined): string[] => {
    const notes = el ? drawnBlock(el).notes : []
    if (notes.length || (el && !el.hasAttribute('data-doc-protected'))) return notes
    const block = docxIndex === undefined ? undefined : readBlocks().get(docxIndex)
    return (block ? noteRefsOf(block) : []).flatMap(({ kind, id }) =>
      kind === 'footnote' ? [id] : [],
    )
  }

  const sectionOf = (el: HTMLElement | undefined) => (el ? drawnBlock(el).section : 0)

  return { marked, footnoteIdsOf, sectionOf }
}
