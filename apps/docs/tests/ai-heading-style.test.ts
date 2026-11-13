// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { executeTool } from '@gladoffice/docs-core/ai/tools'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'

/**
 * A heading the AI makes takes the document's own style for its level at once, so the
 * live view shows the document's heading look before a save
 * (docs/spec/docs-shared-agent.md, Edits by block index).
 */

setModuleLang('en')

// Heading1 is blue in a named heading font; the document has no heading 3 style
const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>' +
  '<w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>' +
  '<w:color w:val="2F5496"/><w:sz w:val="32"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/>' +
  '<w:pPr><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>' +
  '</w:styles>'

const p = (text: string, style?: string) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`

const BODY = [
  p('Summary', 'Heading1'),
  p('The migration is done.'),
  p('Budget', 'Heading1'),
  p('Spending stayed within budget.'),
].join('')

const editors = new Set<Editor>()
afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors.clear()
})

async function open(): Promise<Editor> {
  const parsed = await parseDocx(await buildDocx({ bodyXml: BODY, stylesXml: STYLES_XML }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  // what the app and the CLI do when a document opens
  editor.storage.listNumbering.styles = parsed.styles
  editors.add(editor)
  return editor
}

const NUM_IDS = { bullet: null, ordered: null }

function headings(editor: Editor): PmNode[] {
  const out: PmNode[] = []
  editor.state.doc.forEach((node) => {
    if (node.type.name === 'docHeading') out.push(node)
  })
  return out
}

describe('AI-made headings take the document heading style', () => {
  it('an AI-inserted heading gets the document style for its level', async () => {
    const editor = await open()
    const exec = await executeTool(
      editor,
      {
        id: 't',
        name: 'insert_content',
        input: {
          afterBlockIndex: 3,
          html: '<h1>Next steps</h1><ul><li>Book the review</li><li>Send the notes</li></ul><h3>Later</h3>',
        },
      },
      NUM_IDS,
    )
    expect(exec.mutated).toBe(true)
    const [, , added, h3] = headings(editor)
    expect(added.textContent).toBe('Next steps')
    expect(added.attrs.styleId).toBe('Heading1')
    // no heading 3 style in the document: left to the save's own default, as before
    expect(h3.textContent).toBe('Later')
    expect(h3.attrs.styleId).toBeNull()
    // the live view carries the attribute the document's style CSS targets
    const rendered = [...editor.view.dom.querySelectorAll('[data-style="Heading1"]')].map(
      (el) => el.textContent,
    )
    expect(rendered).toEqual(['Summary', 'Budget', 'Next steps'])
  })

  it('a heading replacing body text gets the document style for its level', async () => {
    const editor = await open()
    await executeTool(
      editor,
      {
        id: 't',
        name: 'replace_blocks',
        input: { startBlockIndex: 3, endBlockIndex: 3, html: '<h2>Costs</h2>' },
      },
      NUM_IDS,
    )
    expect(editor.state.doc.child(3).type.name).toBe('docHeading')
    expect(editor.state.doc.child(3).attrs.styleId).toBe('Heading2')
  })

  it('setHeadingLevel gives the heading the document style for its new level', async () => {
    const editor = await open()
    await executeTool(
      editor,
      {
        id: 't',
        name: 'apply_ops',
        input: {
          ops: [
            { op: 'setHeadingLevel', target: { blockIndexes: [1] }, level: 1 },
            { op: 'setHeadingLevel', target: { blockIndexes: [2] }, level: 2 },
            { op: 'setHeadingLevel', target: { blockIndexes: [0] }, level: 3 },
          ],
        },
      },
      NUM_IDS,
    )
    const doc = editor.state.doc
    expect(doc.child(1).type.name).toBe('docHeading')
    expect(doc.child(1).attrs.styleId).toBe('Heading1')
    expect(doc.child(2).attrs.level).toBe(2)
    expect(doc.child(2).attrs.styleId).toBe('Heading2')
    expect(doc.child(0).attrs.level).toBe(3)
    expect(doc.child(0).attrs.styleId).toBeNull()
  })
})
