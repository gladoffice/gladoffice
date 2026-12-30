// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-export-lifecycle.md, What an export leaves out: a kept block's text
import { expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx, type FieldDisplay } from '@gladoffice/docx-engine'
import { strFromU8, unzipSync } from 'fflate'
import { buildDocx } from '../../docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'
import { editorExtensions } from '../src/editor/extensions'
import { exportContent, type DocumentNotes } from '../src/export-content'
import { documentPlainText } from '../src/plain-text'

const STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/></w:style>' +
  '<w:style w:type="character" w:styleId="Secret"><w:name w:val="Secret"/>' +
  '<w:rPr><w:vanish/></w:rPr></w:style></w:styles>'

const run = (text: string, rPr = '') =>
  `<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`
const hidden = (text: string) => run(text, '<w:vanish/>')
const tracked = (tag: string, content: string) =>
  `<w:${tag} w:id="9" w:author="Ann">${content}</w:${tag}>`
const deleted = tracked('del', '<w:r><w:delText>DELETED</w:delText></w:r>')
const moved = (text: string) => tracked('moveFrom', run(text))
const field = (code: string, result: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> ${code} </w:instrText></w:r>` +
  `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(result)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
/** a line the editor keeps as a block, for a field it does not know */
const caption = (rest: string) => run('Figure ') + field('DOCPROPERTY Figure', '1') + rest
const contentsLine = (title: string) =>
  `<w:pPr><w:pStyle w:val="TOC1"/><w:tabs><w:tab w:val="right" w:pos="9000"/></w:tabs></w:pPr>` +
  `${title}<w:r><w:tab/></w:r>${field('PAGEREF _Toc1', '3')}`
const box = (content: string) =>
  '<w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml"><v:shape style="width:120pt;height:60pt">' +
  `<v:textbox><w:txbxContent><w:p>${content}</w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r>`

async function open(paragraph: string) {
  const parsed = await parseDocx(
    await buildDocx({ bodyXml: `<w:p>${paragraph}</w:p>`, stylesXml: STYLES }),
  )
  const doc = blocksToPmDoc(parsed.blocks) as PmNode
  const node = doc.content![0]!
  return { parsed, doc, node, left: (node.attrs!.fieldDisplay as FieldDisplay | null)?.left }
}

const docOf = (node: PmNode) => ({ type: 'doc', content: [node] })
const hasHiddenText = (node: PmNode) => exportContent(docOf(node)).hidden
const keptLines = (node: PmNode, notes?: DocumentNotes) =>
  documentPlainText(docOf(node), notes).text.split('\n').filter(Boolean)

/** what a reader's edit of the drawn text commits (wireFieldEditing) */
function retype(node: PmNode, from: string, to: string) {
  const { runs: _runs, ...display } = node.attrs!.fieldDisplay as FieldDisplay
  node.attrs!.fieldDisplay = { ...display, left: display.left!.replace(from, to) }
}

const drawn = (doc: PmNode) => {
  const element = document.createElement('div')
  const editor = new Editor({ element, extensions: editorExtensions })
  editor.commands.setContent(doc as never)
  return element
}

it.each([
  ['hidden text in a caption', caption(hidden(' SECRET') + run(' The old site')), ' SECRET'],
  ['moved text in a caption', caption(moved(' SECRET') + run(' The old site')), ' SECRET'],
  [
    'hidden text in a contents line',
    contentsLine(run('The ') + hidden('SECRET ') + run('old one')),
    'SECRET ',
  ],
])(
  'a save after an edit keeps %s where it was, and an export leaves it out',
  async (_, xml, secret) => {
    const { parsed, doc, node, left } = await open(xml)
    expect(left).toContain('SECRET')
    retype(node, 'old', 'new')
    const kept = keptLines(node).join('\n')
    expect(kept).toContain('new')
    expect(kept).not.toMatch(/SECRET|old/)

    const plan = pmDocToSavePlan(doc, parsed.blocks, parsed.extras.elements)
    const saved = strFromU8(
      unzipSync(await saveDocx(parsed, plan.saveBlocks))['word/document.xml']!,
    )
    expect(saved).toContain(xml.replace('old', 'new'))
    expect(saved).toContain(`>${secret}</w:t>`)
  },
)

it('the text of a kept block is told apart from its hidden and moved-away pieces', async () => {
  const mixed =
    run('KEPT') +
    deleted +
    hidden('HIDDEN') +
    run('STYLED', '<w:rStyle w:val="Secret"/>') +
    moved('MOVED') +
    tracked('ins', run('KEPT')) +
    run('KEPT', '<w:vanish w:val="0"/>') +
    run('KEPT', '<w:rPrChange w:id="8" w:author="Ann"><w:rPr><w:vanish/></w:rPr></w:rPrChange>')
  const cap = await open(caption(` ${mixed}`))
  expect(keptLines(cap.node)).toEqual(['Figure 1KEPTKEPTKEPTKEPT'])
  expect(hasHiddenText(cap.node)).toBe(true)
  // in view as Word's own file has it, the moved text struck through
  const page = drawn(cap.doc)
  expect([...page.querySelectorAll('.doc-left-out')].map((el) => el.textContent)).toEqual([
    'HIDDEN',
    'STYLED',
    'MOVED',
  ])
  expect(page.querySelector('.doc-field-text')!.textContent).toBe(cap.left)
  expect(page.querySelector('[style*="line-through"]')!.textContent).toBe('MOVED')

  const boxed = await open(mixed + box(mixed))
  expect(keptLines(boxed.node)).toEqual(['KEPTKEPTKEPTKEPT', 'KEPTKEPTKEPTKEPT'])
  const beside = drawn(boxed.doc).querySelector('.doc-left-out.doc-del')!
  expect(beside.textContent).toBe('DELETED')

  // a piece is found where it stood, not at the first text like it
  const twice = await open(caption(run(' the site') + hidden('the') + run(' end')))
  expect(keptLines(twice.node)).toEqual(['Figure 1 the site end'])
  // retyped text before it: of two words alike the visible one is never dropped
  const doubled = await open(caption(run(' see the old map') + hidden('the') + run(' end')))
  retype(doubled.node, 'old map', 'new plan')
  expect(keptLines(doubled.node)).toEqual(['Figure 1 see the new planthe end'])
  const gone = await open(contentsLine(moved('Chapter')))
  expect(keptLines(gone.node)).toEqual(['3'])
  expect(hasHiddenText(gone.node)).toBe(false)
  expect(drawn(gone.doc).querySelector('.doc-toc-title')!.textContent).toBe('Chapter')
})

it('a note marked in a caption or a text box is listed, where its mark stands', async () => {
  const mark = (id: number, rPr = '') =>
    `<w:r><w:rPr>${rPr}</w:rPr><w:footnoteReference w:id="${id}"/></w:r>`
  const note = (id: string) => ({ id, text: `Note ${id}` })
  const notes = { footnote: ['1', '2', '3', '4'].map(note) }
  const cap = await open(
    caption(
      run(' The old') +
        mark(2) +
        hidden(' SECRET') +
        mark(3, '<w:vanish/>') +
        run(' site') +
        moved('GONE') +
        tracked('moveFrom', mark(4)) +
        mark(1),
    ),
  )
  const list = ['[1] Note 2', '[2] Note 1']
  expect(keptLines(cap.node, notes)).toEqual(['Figure 1 The old[1] site[2]', ...list])
  // the words before a mark retyped: it stays with the text
  retype(cap.node, 'old', 'new')
  expect(keptLines(cap.node, notes)).toEqual([
    'Figure 1 The new site[1][2]',
    '[1] Note 1',
    '[2] Note 2',
  ])
  const listed = await open(contentsLine(run('Old') + mark(2)))
  Object.assign(listed.node.attrs!.fieldDisplay as FieldDisplay, { num: '4' })
  retype(listed.node, 'Old', 'New')
  expect(keptLines(listed.node, notes)).toEqual(['4 New[1] 3', '[1] Note 2'])
  expect(drawn(listed.doc).querySelector('.doc-toc-title [data-note-ref="2"]')).not.toBeNull()
  const marks = [...drawn(cap.doc).querySelectorAll('[data-note-ref]')]
  expect(marks.map((el) => [el.getAttribute('data-note-ref'), el.textContent])).toEqual([
    ['1', ''],
    ['2', ''],
  ])

  const styled = await open(run('Plain') + mark(1, '<w:rStyle w:val="Secret"/>') + mark(2))
  expect(keptLines(styled.node, notes)).toEqual(['Plain[1]', '[1] Note 2'])

  const boxed = await open(run('Beside') + box(run('Boxed') + mark(2) + mark(3, '<w:vanish/>')))
  expect(keptLines(boxed.node, notes)).toEqual(['Boxed[1]', 'Beside', '[1] Note 2'])
  const page = drawn(boxed.doc)
  expect(page.textContent).toContain('Boxed')
  expect(page.querySelector('[data-note-ref="2"]')!.textContent).toBe('1')
  expect(page.querySelector('[data-note-ref="3"]')!.classList).toContain('doc-left-out')
})
