// SPDX-License-Identifier: Apache-2.0
/** Display equations follow their m:jc (docs/spec/docs-word-fidelity.md, section 6). */
import { Editor } from '@tiptap/core'
import { parseDocx } from '@gladoffice/docx-engine'
import { expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

const mathPara = (jc?: string) =>
  '<w:p><m:oMathPara>' +
  (jc ? `<m:oMathParaPr><m:jc m:val="${jc}"/></m:oMathParaPr>` : '') +
  '<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath></m:oMathPara></w:p>'

it('a display equation is drawn at its m:jc alignment', async () => {
  const parsed = await parseDocx(
    await buildDocx({ bodyXml: mathPara('left') + mathPara() + mathPara('right') }),
  )
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  const blocks = [...editor.view.dom.querySelectorAll<HTMLElement>('.doc-protected-formula')]
  expect(blocks.map((b) => b.style.textAlign)).toEqual(['left', '', 'right'])
  editor.destroy()
})

it('a display equation inside a table cell is drawn as math', async () => {
  const parsed = await parseDocx(
    await buildDocx({
      bodyXml:
        '<w:tbl><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc>' +
        `${mathPara()}</w:tc></w:tr></w:tbl><w:p/>`,
    }),
  )
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  const cell = editor.view.dom.querySelector('td')!
  expect(cell.querySelector('math, [class*="math"]')).not.toBeNull()
  editor.destroy()
})
