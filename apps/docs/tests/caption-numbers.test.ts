// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-references-ui.md, Update Field on the numbers of captions
import type { Editor } from '@tiptap/core'
import { expect, it } from 'vitest'
import { type Block, parseDocx } from '@gladoffice/docx-engine'
import { loadMoreOps } from '@gladoffice/docs-core/ai/more-op-catalog'
import { executeOps } from '@gladoffice/docs-core/ai/ops'
import { renumberCaptions } from '@gladoffice/docs-core/editor/caption-numbers'
import { blocksToPmDoc, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { insertReferenceCaption } from '@gladoffice/docs-core/editor/insert-caption'
import { collectTocEntries } from '@gladoffice/docs-core/editor/toc-field'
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

it('Update Field numbers a caption beside a row of floating pictures, and those after it', async () => {
  const picture = (id: number, left: number) =>
    `<w:r><w:drawing><wp:anchor behindDoc="0"><wp:positionH relativeFrom="column"><wp:posOffset>${left}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="2950000" cy="914400"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="${id}" name="P${id}"/>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="P${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`
  const row = caption('4', 'row').replace(
    '<w:p>',
    () => `<w:p>${picture(3, 0)}${picture(4, 2990000)}`,
  )
  const bodyXml = row + caption('9', 'next')
  const outcome = await editAndSave({ bodyXml, withImage: true }, (editor, parsed) => {
    expect(update(editor, parsed)).toBe(2)
    expect(shown(editor)).toEqual(['Figure 1 row', 'Figure 2 next'])
  })
  expect(read(saved(outcome).xml).numbers).toEqual(['1', '2'])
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

it('a new number in two looks is written as one field', async () => {
  const outcome = await editAndSave(
    run('x').replace(/^.*$/, (r) => `<w:p>${r}</w:p>`),
    (editor, parsed) => {
      editor.commands.setNodeSelection(0)
      insertReferenceCaption(editor, parsed.blocks, 'Figure', 'new')
      const { tr } = editor.state
      const at = after(editor, 'Figure ')
      tr.replaceWith(at, at + 1, editor.schema.text('10', editor.state.doc.nodeAt(at)!.marks))
      editor.view.dispatch(tr.addMark(at, at + 1, editor.schema.marks.bold!.create()))
    },
  )
  expect(saved(outcome).xml.match(/<w:instrText/g)).toHaveLength(1)
})

it('Update Field leaves the number a tracked deletion holds for Reject', async () => {
  const by = 'w:author="Ann" w:date="2026-01-01T00:00:00Z"'
  const deleted = caption('1', 'one').replace(
    /(<w:p>)(.*)(<\/w:p>)/s,
    (_, a, inner, b) =>
      `${a}<w:del w:id="5" ${by}>${inner.replace(/w:t(?=[ >])/g, 'w:delText').replace(/w:instrText/g, 'w:delInstrText')}</w:del>${b}`,
  )
  await editAndSave(deleted + caption('2', 'two'), (editor, parsed) => {
    expect(update(editor, parsed)).toBe(1)
    expect(shown(editor)).toEqual(['Figure 1 one', 'Figure 1 two'])
  })
})

it('Update Field counts a hidden restart without a result', async () => {
  const hidden = `<w:p>${run('x')}${mark('begin')}<w:r><w:instrText> SEQ Figure \\h \\r 9 </w:instrText></w:r>${mark('end')}</w:p>`
  await editAndSave(hidden + caption('10', 'ten'), (editor, parsed) => {
    expect(update(editor, parsed)).toBe(0)
  })
})

it('a reference to a whole caption shows none of its hidden words', async () => {
  await loadMoreOps()
  const enclosed = caption('7', 'Costs')
    .replace('<w:p>', '<w:p><w:bookmarkStart w:id="9" w:name="_Ref1"/>')
    .replace(
      '</w:p>',
      '<w:r><w:rPr><w:vanish/></w:rPr><w:t>SECRET</w:t></w:r><w:bookmarkEnd w:id="9"/></w:p>',
    )
  const ref = `<w:p>${mark('begin')}<w:r><w:instrText> REF _Ref1 \\h </w:instrText></w:r>${mark('separate')}${run('old')}${mark('end')}</w:p>`
  await editAndSave(enclosed + ref, (editor) => {
    expect(executeOps(editor, [{ op: 'updateFields' }]).ok).toBe(true)
    expect(editor.state.doc.child(1).textContent).toBe('Figure 1 Costs')
  })
})

it('a number in a link field stays in the block that shows it', async () => {
  const link = `<w:p>${mark('begin')}<w:r><w:instrText> HYPERLINK "https://a.example" </w:instrText></w:r>${mark('separate')}<w:fldSimple w:instr=" SEQ Figure ">${run('1')}</w:fldSimple>${mark('end')}</w:p>`
  await editAndSave(link + caption('2', 'two'), (editor, parsed) => {
    expect(update(editor, parsed)).toBe(0)
  })
})

it('a list of contents takes a heading without its tracked deletions', async () => {
  const by = 'w:author="Ann" w:date="2026-01-01T00:00:00Z"'
  const heading = `<w:p><w:pPr><w:outlineLvl w:val="0"/></w:pPr>${run('Kept')}<w:del w:id="5" ${by}><w:r><w:delText>GONE</w:delText></w:r></w:del></w:p>`
  await editAndSave(heading, (editor) => {
    const entries = collectTocEntries(editor)
    expect(entries?.map(({ text }) => text)).toEqual(['Kept'])
  })
})

it.each([
  ['Figure 4 Supply', 'Figure 1 Supply'],
  ['Figure 4Supply', 'Figure 1Supply'],
  ['Figure 4 Costs 2025', 'Figure 1 Costs 2025'],
])('a caption typed anew as "%s" has one number after Update Field', async (typed, updated) => {
  const outcome = await editAndSave(block('3', '2024 results'), (editor, parsed) => {
    type(editor, 'Figure 3 2024 results', typed)
    expect(update(editor, parsed)).toBe(1)
    expect(shown(editor)).toEqual([updated])
  })
  expect(read(saved(outcome).xml)).toEqual({ numbers: ['1'], lines: [updated] })
})
