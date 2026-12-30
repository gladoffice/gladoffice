// SPDX-License-Identifier: Apache-2.0
/** Display equations follow their m:jc (docs/spec/docs-word-fidelity.md, section 6). */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { acceptAllRevisions, rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'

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
  expect(blocks.map((b) => b.style.textAlign)).toEqual(['left', 'center', 'right'])
  editor.destroy()
})

it("a display equation has its paragraph's own line height and spacing", async () => {
  const pPr =
    '<w:pPr><w:spacing w:beforeAutospacing="1" w:after="480" w:line="360" w:lineRule="exact"/><w:contextualSpacing w:val="0"/></w:pPr>'
  const parsed = await parseDocx(
    await buildDocx({ bodyXml: mathPara().replace('<w:p>', `<w:p>${pPr}`) }),
  )
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  const { style, classList } = editor.view.dom.querySelector<HTMLElement>('.doc-protected-formula')!
  expect(style.lineHeight).toBe('18pt')
  expect(style.marginTop).toContain('14')
  expect(style.marginBottom).toContain('24')
  expect([...classList]).toEqual(expect.arrayContaining(['doc-lh-fixed', 'ctx-sp-off']))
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

const bare = (token: string) => `<m:oMath><m:r><m:t>${token}</m:t></m:r></m:oMath>`

/** the saved paragraph holds the bare equation alone, no m:oMathPara */
const paragraphOf = (token: string) => new RegExp(`<w:p(?: [^>]*)?>${bare(token)}</w:p>`)

async function open(bodyXml: string) {
  const parsed = await parseDocx(await buildDocx({ bodyXml }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  const drawn = () =>
    [...editor.view.dom.querySelectorAll<HTMLElement>('.doc-inline-math')].map((atom) => [
      atom.querySelector('math')!.textContent,
      atom.dataset.display,
      atom.querySelector('math')!.getAttribute('display'),
    ])
  const save = async () => {
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const files = unzipSync(await saveDocx(parsed, plan.saveBlocks))
    return strFromU8(files['word/document.xml']!)
  }
  return { editor, drawn, save }
}

const REV = 'w:author="B" w:date="2026-01-01T00:00:00Z"'
const replaced =
  `<w:p><w:del w:id="5" ${REV}>${bare('x')}</w:del>` +
  `<w:ins w:id="6" ${REV}>${bare('y')}</w:ins></w:p>`

it('the bare equation left after Accept or Reject is a display equation at once', async () => {
  for (const [act, left] of [
    [acceptAllRevisions, 'y'],
    [rejectAllRevisions, 'x'],
  ] as const) {
    const { editor, drawn, save } = await open(replaced)
    const both = [
      ['x', undefined, 'inline'],
      ['y', undefined, 'inline'],
    ]
    expect(drawn(), 'side by side on one line').toEqual(both)
    expect(await save(), 'unedited').toContain(replaced)
    const before = editor.getJSON()
    act(editor)
    expect(drawn()).toEqual([[left, 'center', 'block']])
    expect(await save()).toMatch(paragraphOf(left))
    editor.commands.undo()
    expect(editor.getJSON(), 'one undo step').toEqual(before)
    expect(drawn()).toEqual(both)
    editor.destroy()
  }
})

it('a bare equation is inline while text stands beside it, and a display one without', async () => {
  const { editor, drawn, save } = await open(
    `<w:p>${bare('x')}<w:r><w:t xml:space="preserve"> </w:t></w:r></w:p>`,
  )
  const inline = [['x', undefined, 'inline']]
  const display = [['x', 'center', 'block']]
  // the class takes the paragraph's first-line indent off the full-width equation
  const alone = () => editor.view.dom.querySelectorAll('p.doc-math-alone').length
  expect(drawn()).toEqual(inline)
  expect(alone()).toBe(0)
  editor.commands.deleteRange({ from: 2, to: 3 })
  expect(drawn()).toEqual(display)
  expect(alone()).toBe(1)
  expect(await save()).toMatch(paragraphOf('x'))
  // the equation itself changes and is still alone
  const { attrs } = editor.state.doc.nodeAt(1)!
  editor.view.dispatch(
    editor.state.tr.setNodeMarkup(1, undefined, { ...attrs, omml: bare('z'), text: 'z' }),
  )
  expect(drawn()).toEqual([['z', 'center', 'block']])
  editor.commands.insertContentAt(1, 'So ')
  expect(drawn()).toEqual([['z', undefined, 'inline']])
  expect(alone()).toBe(0)
  editor.destroy()
})

it('a bare equation left alone in a list item stays inline, beside its marker', async () => {
  const { editor, drawn } = await open(
    '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>' +
      `${bare('x')}<w:r><w:t>Q</w:t></w:r></w:p>`,
  )
  expect(editor.state.doc.child(0).type.name).toBe('docListItem')
  editor.commands.deleteRange({ from: 2, to: 3 })
  expect(editor.state.doc.child(0).childCount).toBe(1)
  expect(drawn()).toEqual([['x', undefined, 'inline']])
  editor.destroy()
})

it('a bare equation alone in a table cell is a display equation', async () => {
  const cell = (inner: string) => `<w:tc><w:p>${inner}</w:p></w:tc>`
  const { editor, drawn } = await open(
    '<w:tbl><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid><w:tr>' +
      `${cell(bare('x'))}${cell(`<w:r><w:t>So</w:t></w:r>${bare('y')}`)}</w:tr></w:tbl><w:p/>`,
  )
  expect(drawn()).toEqual([
    ['x', 'center', 'block'],
    ['y', undefined, 'inline'],
  ])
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

it('a display equation in a paragraph has the font of a display equation block', () => {
  const css = (file: string) => readFileSync(join(__dirname, '../src/renderer', file), 'utf8')
  const font = (rule: string) => /font-family:([^;]+);/.exec(rule)?.[1]
  const block = /\n\.doc-formula-math \{[^}]*\}/.exec(css('styles.css'))![0]
  const atom = /\n\.doc-inline-math\[data-display\] math \{[^}]*\}/.exec(
    css('styles-notes-math.css'),
  )![0]
  expect(font(block)).toContain('Math')
  expect(font(atom)).toBe(font(block))
})

it('a display equation has no chip box around it', () => {
  // Word lays a display equation out as a paragraph line: the chip's border and padding
  // put every equation about 20 px lower than Word (docs/spec/equations.md, 3)
  const css = readFileSync(join(__dirname, '../src/renderer/styles.css'), 'utf8')
  const rule = /\n\.doc-protected-formula\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
  expect(rule).toMatch(/padding:\s*0/)
  expect(rule).toMatch(/border:\s*0/)
})
