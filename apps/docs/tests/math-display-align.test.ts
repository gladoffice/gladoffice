// SPDX-License-Identifier: Apache-2.0
/** Display equations follow their m:jc (docs/spec/docs-word-fidelity.md, section 6). */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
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

it('a display equation beside text is drawn as display math at its m:jc alignment', async () => {
  const beside = (p: string) => p.replace('<w:p>', '<w:p><w:r><w:t>So</w:t><w:br/></w:r>')
  const inline = mathPara().replace(/<\/?m:oMathPara>/g, '')
  const parsed = await parseDocx(
    await buildDocx({ bodyXml: [mathPara('left'), mathPara(), inline].map(beside).join('') }),
  )
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  const atoms = [...editor.view.dom.querySelectorAll<HTMLElement>('.doc-inline-math')]
  expect(atoms.map((a) => a.dataset.display)).toEqual(['left', 'center', undefined])
  expect(atoms.map((a) => a.querySelector('math')!.getAttribute('display'))).toEqual([
    'block',
    'block',
    'inline',
  ])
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

it("a display equation is drawn at its paragraph's size", async () => {
  const big =
    '<w:style w:type="paragraph" w:styleId="Big"><w:name w:val="Big"/>' +
    '<w:rPr><w:sz w:val="36"/></w:rPr></w:style>'
  const parsed = await parseDocx(
    await buildDocx({
      extraStylesXml: big,
      bodyXml:
        '<w:p><w:pPr><w:pStyle w:val="Big"/></w:pPr><m:oMathPara>' +
        '<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath></m:oMathPara></w:p>',
    }),
  )
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  // Word draws an equation whose runs give no size at its paragraph's (equations.md 3)
  const host = editor.view.dom.querySelector<HTMLElement>('.doc-formula-math')!
  expect(host.style.fontSize).toBe('18pt')
  editor.destroy()
})

it('a display equation has no chip box around it', () => {
  // Word lays a display equation out as a paragraph line: the chip's border and padding
  // put every equation about 20 px lower than Word (docs/spec/equations.md, 3)
  const css = readFileSync(join(__dirname, '../src/renderer/styles.css'), 'utf8')
  const rule = /\n\.doc-protected-formula\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
  expect(rule).toMatch(/padding:\s*0/)
  expect(rule).toMatch(/border:\s*0/)
})
