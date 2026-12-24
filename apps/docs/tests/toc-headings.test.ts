// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { generateTocFieldXml, parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { collectHeadings } from '@gladoffice/docs-core/editor/headings'
import { insertReferencesToc } from '@gladoffice/docs-core/editor/references'

const editors = new Set<Editor>()

afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors.clear()
})

const p = (pPr: string, text: string) =>
  `<w:p><w:pPr>${pPr}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`

async function open(bodyXml: string): Promise<Editor> {
  const bytes = await buildDocx({
    extraStylesXml:
      '<w:style w:type="paragraph" w:styleId="MySub"><w:name w:val="My Sub"/><w:basedOn w:val="Heading2"/></w:style>',
    bodyXml,
  })
  const parsed = await parseDocx(bytes)
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  editors.add(editor)
  return editor
}

/** H1/H2/H3 via built-in styles, direct outlineLvl and a basedOn custom style */
const openMixedHeadingsDoc = () =>
  open(
    [
      p('<w:pStyle w:val="Heading1"/>', 'Chapter 1'),
      p('', 'body text'),
      p('<w:pStyle w:val="Heading2"/>', 'Section 1.1'),
      p('<w:outlineLvl w:val="2"/>', 'Topic 1.1.1'),
      p('<w:pStyle w:val="MySub"/>', 'Section 1.2'),
    ].join(''),
  )

describe('TOC heading collection', () => {
  it('a contents table has the visible words of a heading, and no hidden heading', async () => {
    const hidden = '<w:r><w:rPr><w:vanish/></w:rPr><w:t>Secret</w:t></w:r></w:p>'
    const h1 = '<w:pStyle w:val="Heading1"/>'
    const editor = await open(
      `<w:p><w:pPr>${h1}</w:pPr>${hidden}${p(h1, 'Open').replace('</w:p>', hidden)}`,
    )
    expect(insertReferencesToc(editor, (key) => key)).toBeUndefined()
    const lines: unknown[] = []
    editor.state.doc.descendants((node) => {
      if (node.attrs.fieldDisplay) lines.push(node.attrs.fieldDisplay.left)
    })
    expect(lines).toEqual(['Open'])
  })

  it('collects H1-H3 headings with levels in document order', async () => {
    const editor = await openMixedHeadingsDoc()
    const headings = collectHeadings(editor.state.doc)
    expect(headings.map((h) => [h.text, h.level])).toEqual([
      ['Chapter 1', 1],
      ['Section 1.1', 2],
      ['Topic 1.1.1', 3],
      ['Section 1.2', 2],
    ])
  })

  it('generates a level-indented TOC field from the collected headings', async () => {
    const editor = await openMixedHeadingsDoc()
    const entries = collectHeadings(editor.state.doc).map(({ level, text }) => ({ level, text }))
    const frags = generateTocFieldXml(entries)
    expect(frags[0]).toContain(' TOC \\o "1-3" ')
    expect(frags.map((f) => /w:pStyle w:val="(TOC\d)"/.exec(f)?.[1])).toEqual([
      'TOC1',
      'TOC2',
      'TOC3',
      'TOC2',
    ])
  })
})
