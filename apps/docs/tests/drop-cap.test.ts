// SPDX-License-Identifier: Apache-2.0
// Insert › Drop Cap makes what Word makes: the initial in a paragraph of its own
// (docs/spec/docs-word-fidelity.md, 18, Drop caps).
import { beforeAll, expect, it } from 'vitest'
import type { Editor } from '@tiptap/core'
import { loadMoreOps } from '@gladoffice/docs-core/ai/more-op-catalog'
import { executeOps, type OpContext } from '@gladoffice/docs-core/ai/ops'
import { rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { edit, p, run, table } from './helpers/cell-file'

const TIMES =
  '<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:b/><w:sz w:val="24"/></w:rPr>'
const STORY =
  '<w:p><w:bookmarkStart w:id="4" w:name="Start"/><w:bookmarkEnd w:id="4"/>' +
  `<w:r>${TIMES}<w:t>Once upon</w:t></w:r>${run('atime')}</w:p>`
const open = async (bodyXml: string) => edit(await buildDocx({ bodyXml }))
const drop = (editor: Editor, dropCap: object | null, index = 0, ctx: OpContext = {}) =>
  executeOps(editor, [{ op: 'setParagraphFormat', target: { blockIndexes: [index] }, dropCap }], {
    source: 'ui',
    ...ctx,
  })
const texts = (editor: Editor) => {
  const out: string[] = []
  editor.state.doc.forEach((node) => void out.push(node.textContent))
  return out
}
const classes = (editor: Editor) =>
  [...editor.view.dom.children].map((el) => el.classList.contains('drop-cap-frame'))

beforeAll(loadMoreOps)

it('Insert Drop Cap writes the initial as a paragraph of its own, as Word does', async () => {
  const file = await open(STORY)
  expect(drop(file.editor, { type: 'drop' }).ok).toBe(true)
  expect(texts(file.editor)).toEqual(['O', 'nce uponatime'])
  const { xml, bytes } = await file.save()
  const [initial, body] = xml.match(/<w:p>.*?<\/w:p>/g)!
  expect(initial).toContain('<w:keepNext/><w:framePr w:dropCap="drop" w:lines="3" w:wrap="around"')
  // three lines of 12 pt Times New Roman; Word wrote 819, 106 and -10 for 11.8 pt
  expect(initial).toContain('w:line="828" w:lineRule="exact"')
  expect(initial).toContain('<w:position w:val="-10"/>')
  expect(initial).toContain('<w:sz w:val="108"/>')
  expect(initial).toContain('<w:b/>')
  expect(body).not.toContain('framePr')
  expect(body).toContain(`${TIMES}<w:t>nce upon</w:t>`)
  expect(body).toContain('w:name="Start"')
  // the saved file gives the same drop cap back
  const again = await edit(bytes)
  expect(texts(again.editor)).toEqual(['O', 'nce uponatime'])
  expect(classes(again.editor)).toEqual([true, false])
  expect(JSON.parse(again.editor.state.doc.firstChild!.attrs.dropCap)).toEqual({
    type: 'drop',
    lines: 3,
  })
  expect((await again.save()).xml).toBe(xml)
  // and can be changed and taken off there, from either paragraph
  drop(again.editor, { type: 'margin', lines: 2 }, 1)
  expect(texts(again.editor)).toEqual(['O', 'nce uponatime'])
  expect((await again.save()).xml).toContain('w:dropCap="margin" w:lines="2"')
  drop(again.editor, null, 0)
  const plain = (await again.save()).xml
  expect(texts(again.editor)).toEqual(['Once uponatime'])
  expect(plain.match(/<w:sz w:val="\d+"/g)).toEqual(Array(2).fill('<w:sz w:val="24"'))
  expect(plain).toContain('w:name="Start"')
  expect(plain).not.toMatch(/framePr|w:position/)
})

it('a drop cap of a small text is a drop cap too', async () => {
  const { editor } = await open(
    p('<w:r><w:rPr><w:sz w:val="14"/></w:rPr><w:t>Small print</w:t></w:r>'),
  )
  drop(editor, { type: 'drop', lines: 2 })
  expect(classes(editor)).toEqual([true, false])
})

it('a drop cap an older version wrote on the whole paragraph is mended when it is set again', async () => {
  const frame =
    '<w:framePr w:dropCap="drop" w:lines="3" w:wrap="around" w:vAnchor="text" w:hAnchor="text"/>'
  const file = await open(p(`<w:pPr>${frame}</w:pPr>${run('Once upon a time')}`))
  drop(file.editor, { type: 'drop' })
  expect(texts(file.editor)).toEqual(['O', 'nce upon a time'])
  drop(file.editor, null)
  expect((await file.save()).xml).not.toContain('framePr')
})

it('nothing to enlarge and a paragraph in a table cell get no drop cap', async () => {
  const { editor } = await open(p() + p(run('A')) + table(p(run('Cell text'))) + p(run('End')))
  const before = editor.getJSON()
  for (const index of [0, 1, 2])
    expect(drop(editor, { type: 'drop' }, index).results[0]!.changed).toBe(0)
  expect(editor.getJSON()).toEqual(before)
})

it('a drop cap made with Track Changes on can be rejected', async () => {
  const file = await open(STORY)
  drop(file.editor, { type: 'drop' }, 0, { source: 'ai', track: { author: 'Ada' } })
  const { xml } = await file.save()
  expect(xml).toContain('<w:ins ')
  expect(xml).toContain('<w:del ')
  rejectAllRevisions(file.editor)
  expect(texts(file.editor)).toEqual(['Once uponatime'])
})
