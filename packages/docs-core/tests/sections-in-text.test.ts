// SPDX-License-Identifier: Apache-2.0
// The sections read from the text are the saved file's (docs-insert-ui.md, Place).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseDocx, readSections, saveDocx, type SectionInfo } from '@gladoffice/docx-engine'
import { Editor } from '@tiptap/core'
import { expect, it } from 'vitest'
import { blocksToPmDoc, pmDocToSavePlan } from '../src/editor/convert'
import { placeless } from '../src/editor/drag-copy'
import { editorExtensions } from '../src/editor/extensions'
import { sectionAt, sectionsInText } from '../src/editor/sections-in-text'

/** six sections that end in paragraphs with text; `alone`: eight, two end in one of their own */
async function open(alone = false) {
  const file = join(import.meta.dirname, '../../../fixtures/docs/09-sections-orientation.docx')
  let parsed = await parseDocx(new Uint8Array(readFileSync(file)))
  let saved = readSections(parsed)
  if (alone) {
    const blocks = pmDocToSavePlan(blocksToPmDoc(parsed.blocks, saved), parsed.blocks).saveBlocks
    const xml = (si: number) => `<w:p><w:pPr>${saved[si]!.sectPrXml}</w:pPr></w:p>`
    blocks.splice(2, 0, { kind: 'xml', xml: xml(1) })
    blocks.unshift(blocks.shift()!, { kind: 'xml', xml: xml(0) })
    parsed = await parseDocx(await saveDocx(parsed, blocks))
    saved = readSections(parsed)
  }
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks, saved),
  })
  const place = (is: (attrs: Record<string, unknown>) => boolean) =>
    editor.state.doc.children.findIndex(({ attrs }) => is(attrs))
  /** where the block that ends saved section `si` stands */
  const endOf = (si: number) => place((a) => a.docxIndex === saved[si]!.lastBlockIndex)
  const posOf = (at: number) =>
    editor.state.doc.children.slice(0, at).reduce((pos, node) => pos + node.nodeSize, 0)
  const list = () => sectionsInText(editor.state.doc, saved, parsed)
  /** the text and the file agree on how many sections there are, and on each one's page */
  const agrees = async () => {
    const plan = pmDocToSavePlan(editor.getJSON() as never, parsed.blocks)
    const written = readSections(await parseDocx(await saveDocx(parsed, plan.saveBlocks)))
    const page = ({ settings, startType }: SectionInfo) =>
      [settings.pageWidth, settings.pageHeight, startType, settings.columns].join(' ')
    expect(list().map(({ info }) => page(info))).toEqual(written.map(page))
    return written.length
  }
  return { editor, parsed, saved, endOf, posOf, list, agrees }
}

it('both halves of a paragraph split by a new break are in their own sections', async () => {
  const { editor, saved, endOf, posOf, list, agrees } = await open()
  const at = endOf(0)
  expect(editor.state.doc.child(at).textContent).toContain('This title page')
  const pos = posOf(at) + 1 + 'This title'.length
  const { tr, schema } = editor.state
  const own = editor.state.doc.child(at).attrs
  tr.split(pos, 1).setNodeMarkup(posOf(at), undefined, { ...own, sectionBreak: false })
  const genXml = `<w:p><w:pPr>${saved[0]!.sectPrXml}</w:pPr></w:p>`
  tr.insert(pos + 1, schema.nodes.docProtected!.create({ genXml }))
  editor.view.dispatch(tr)
  expect(editor.state.doc.child(at).attrs.docxIndex).toBe(own.docxIndex)
  expect(editor.state.doc.child(at + 2).attrs.docxIndex).toBe(own.docxIndex)
  expect([at, at + 1, at + 2, at + 3].map((i) => sectionAt(list(), i))).toEqual([0, 0, 1, 2])
  expect(list().map(({ info }) => info.lastBlockIndex)).toEqual([
    -1,
    ...saved.map((s) => s.lastBlockIndex),
  ])
  expect(await agrees()).toBe(saved.length + 1)
})

it('a saved break moved above another one is listed where it stands', async () => {
  const { editor, saved, endOf, posOf, list, agrees } = await open(true)
  const protectedEnds = saved
    .slice(0, -1)
    .flatMap((_, si) =>
      editor.state.doc.child(endOf(si)).type.name === 'docProtected' ? [si] : [],
    )
  expect(protectedEnds.length).toBeGreaterThan(1)
  const [one, two] = protectedEnds as [number, number]
  const from = endOf(two)
  const node = editor.state.doc.child(from)
  const start = posOf(from)
  editor.view.dispatch(
    editor.state.tr
      .delete(start, start + node.nodeSize)
      .insert(posOf(endOf(one)), node.type.create(placeless(node))),
  )
  const ends = saved.map((s) => s.lastBlockIndex)
  const [moved] = ends.splice(two, 1)
  ends.splice(one, 0, moved!)
  expect(list().map(({ info }) => info.lastBlockIndex)).toEqual(ends)
  expect(await agrees()).toBe(saved.length)
})

it('a copied section break is listed as often as the saved file has it', async () => {
  const { editor, saved, endOf, list, agrees } = await open(true)
  // the breaks that are paragraphs of their own are in the file twice then; a paragraph with
  // text leaves its break with the original
  let count = saved.length
  for (let si = 0; si < saved.length - 1; si++) {
    const node = editor.state.doc.child(endOf(si))
    if (node.type.name === 'docProtected') count++
    const copy = node.type.create(placeless(node), node.content, node.marks)
    editor.view.dispatch(editor.state.tr.insert(0, copy))
  }
  expect(count).toBeGreaterThan(saved.length)
  expect(count).toBeLessThan(2 * saved.length - 1)
  expect(list()).toHaveLength(count)
  expect(await agrees()).toBe(count)
})

it('a document that is still coming in has all its sections, the missing ones at its end', async () => {
  const { editor, parsed, saved, endOf, posOf } = await open()
  editor.view.dispatch(editor.state.tr.delete(posOf(endOf(1) + 2), editor.state.doc.content.size))
  const names = (opening: boolean) =>
    sectionsInText(editor.state.doc, saved, parsed, undefined, opening).map(
      ({ info }) => info.lastBlockIndex,
    )
  expect(names(true)).toEqual(saved.map((s) => s.lastBlockIndex))
  expect(names(false)).toHaveLength(3)
  const list = sectionsInText(editor.state.doc, saved, parsed, undefined, true)
  expect(sectionAt(list, endOf(1) + 1)).toBe(2)
})
