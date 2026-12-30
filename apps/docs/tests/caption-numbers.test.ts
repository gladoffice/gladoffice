// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-references-ui.md, Update Field on the numbers of captions
import type { Editor } from '@tiptap/core'
import { expect, it } from 'vitest'
import { type Block, parseDocx } from '@gladoffice/docx-engine'
import { renumberCaptions } from '@gladoffice/docs-core/editor/caption-numbers'
import { blocksToPmDoc, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { insertReferenceCaption } from '@gladoffice/docs-core/editor/references'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const caption = (number: string, title: string, code = 'SEQ Figure \\* ARABIC') =>
  `<w:p>${run('Figure ')}${mark('begin')}<w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>${mark('separate')}` +
  `<w:r><w:rPr><w:b/></w:rPr><w:t>${number}</w:t></w:r>${mark('end')}${run(` ${title}`)}</w:p>`

/** a caption beside a field the editor does not know: a block shown by its fields */
const block = (...of: Parameters<typeof caption>) =>
  caption(...of).replace(
    '</w:p>',
    `${mark('begin')}<w:r><w:instrText> DOCPROPERTY x </w:instrText></w:r>${mark('separate')}${mark('end')}</w:p>`,
  )

const update = (editor: Editor, parsed: { blocks: Block[] }) => {
  const { tr } = editor.state
  const count = renumberCaptions(tr, parsed.blocks)
  editor.view.dispatch(tr)
  return count
}
const shown = (editor: Editor) =>
  editor.state.doc.children.map((node) => node.attrs.fieldDisplay?.left ?? node.textContent)
const type = (editor: Editor, was: string, now: string) => {
  const target = [...editor.view.dom.querySelectorAll('.doc-field-text')].find((el) =>
    el.textContent!.includes(was),
  )
  if (!target) {
    const end = after(editor, was)
    editor.view.dispatch(editor.state.tr.insertText(now, end - was.length, end))
    return
  }
  target.textContent = target.textContent!.replace(was, now)
  target.dispatchEvent(new Event('input', { bubbles: true }))
  window.dispatchEvent(new Event('ai-docs-commit-tables'))
}
/** what stands between the marks of each field, and the text of each paragraph */
const read = (xml: string) => ({
  numbers: [...xml.matchAll(/"separate"\/><\/w:r>(.*?)<w:fldChar[^>]*"end"/gs)]
    .map(([, r]) => r.replace(/<[^>]+>/g, ''))
    .filter(Boolean),
  lines: [...xml.matchAll(/<w:p[ >].*?<\/w:p>/gs)].map(([p]) =>
    p.replace(/<w:instrText.*?<\/w:instrText>|<[^>]+>/gs, ''),
  ),
})

const kinds = [
  ['paragraphs', caption],
  ['blocks', block],
] as const

it.each(kinds)('Update Field numbers the captions in the order of the text: %s', async (_, of) => {
  const body = of('1', 'one') + of('3', 'three') + of('4', 'four')
  const outcome = await editAndSave(body, (editor, parsed) => {
    editor.commands.setNodeSelection(0)
    insertReferenceCaption(editor, parsed.blocks, 'Figure', 'new')
    expect(update(editor, parsed)).toBe(0)
    expect(shown(editor)).toEqual([
      'Figure 1 one',
      'Figure 2 new',
      'Figure 3 three',
      'Figure 4 four',
    ])
    editor.commands.setNodeSelection(0)
    editor.commands.deleteSelection()
    expect(update(editor, parsed)).toBe(3)
    expect(update(editor, parsed)).toBe(0)
  })
  const { numbers, lines } = read(saved(outcome).xml)
  expect(numbers).toEqual(['1', '2', '3'])
  expect(lines).toEqual(expect.arrayContaining(['Figure 1 new', 'Figure 2 three', 'Figure 3 four']))
})

it('Insert Caption between two numbers the later ones, and one Undo takes both back', async () => {
  await editAndSave(caption('1', 'one') + block('2', 'two'), (editor, parsed) => {
    editor.commands.setNodeSelection(0)
    insertReferenceCaption(editor, parsed.blocks, 'Figure', 'new')
    expect(shown(editor)).toEqual(['Figure 1 one', 'Figure 2 new', 'Figure 3 two'])
    editor.commands.undo()
    expect(shown(editor)).toEqual(['Figure 1 one', 'Figure 2 two'])
  })
})

it('a new caption has the look it has when it is opened again', async () => {
  const look = ({ attrs, content }: PmNode) => [
    [attrs!.align, attrs!.spaceBefore, attrs!.spaceAfter],
    content!.map(({ text, marks }) => {
      const { color, sizeHalfPoints } = marks!.find(({ type }) => type === 'docTextStyle')!.attrs!
      return [text, color, sizeHalfPoints]
    }),
  ]
  const captionOf = (doc: PmNode) =>
    doc.content!.find(({ content }) => content?.[0]?.text === 'Figure ')!
  let inserted: unknown
  const outcome = await editAndSave(`<w:p>${run('Body')}</w:p>`, (editor, parsed) => {
    insertReferenceCaption(editor, parsed.blocks, 'Figure', 'new')
    inserted = look(captionOf(editor.getJSON() as PmNode))
  })
  const { blocks } = await parseDocx(saved(outcome).bytes)
  expect(inserted).toEqual(look(captionOf(blocksToPmDoc(blocks))))
})

it.each(kinds)(
  'a caption keeps its typed text and its look when its number changes: %s',
  async (_, of) => {
    const body = of('2', 'one 2') + of('99', 'two 9')
    const outcome = await editAndSave(body, (editor, parsed) => {
      type(editor, 'one', 'first')
      expect(update(editor, parsed)).toBe(2)
      type(editor, 'two', 'second')
      expect(shown(editor)).toEqual(['Figure 1 first 2', 'Figure 2 second 9'])
      editor.commands.setNodeSelection(0)
      editor.commands.deleteSelection()
      expect(update(editor, parsed)).toBe(1)
      expect(shown(editor)).toEqual(['Figure 1 second 9'])
    })
    const { xml } = saved(outcome)
    expect(read(xml).numbers).toEqual(['1'])
    expect(read(xml).lines).toContain('Figure 1 second 9')
    expect(xml).toContain('<w:rPr><w:b/></w:rPr><w:t>1</w:t>')
  },
)

it('a label counted by headings keeps its numbers', async () => {
  const body = caption('5', 'a', 'SEQ Figure \\s 1') + caption('7', 'b')
  await editAndSave(body, (editor, parsed) => {
    expect(update(editor, parsed)).toBe(0)
    expect(shown(editor)).toEqual(['Figure 5 a', 'Figure 7 b'])
  })
})
