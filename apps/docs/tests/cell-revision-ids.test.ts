// SPDX-License-Identifier: Apache-2.0
// Revision ids stay unique (docs/spec/docs-source-roundtrip.md): a cell patch takes its ids while
// the save is planned, so they must clear the ids a document saved before already holds.
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

it('a tracked cell edit in a document saved before never repeats a revision id', async () => {
  // 9001 is the first id an earlier session of this editor wrote
  const body =
    '<w:p><w:ins w:id="9001" w:author="Me"><w:r><w:t>earlier</w:t></w:r></w:ins></w:p>' +
    '<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>' +
    '<w:p><w:r><w:t>Cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>'
  const parsed = await parseDocx(await buildDocx({ bodyXml: body }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text === 'Cell') at = pos
  })
  const tracked = editor.schema.marks.ins!.create({ author: 'Me' })
  editor.view.dispatch(editor.state.tr.insert(at + 4, editor.schema.text(' more', [tracked])))
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
  const saved = await saveDocx(parsed, plan.saveBlocks)
  const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
  const ids = [...xml.matchAll(/<w:(?:ins|del)\b[^>]*\bw:id="(\d+)"/g)].map((m) => m[1])
  expect(xml).toContain(' more')
  expect(ids).toHaveLength(2)
  expect(new Set(ids).size).toBe(2)
  editor.destroy()
})
