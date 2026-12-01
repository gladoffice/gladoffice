// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { executeOps } from '@gladoffice/docs-core/ai/ops'
import { executeTool } from '@gladoffice/docs-core/ai/tools'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'

/**
 * The apply_ops result names the blocks a targeted op changed, and nodeType docParagraph
 * is what "all body text" means (docs/spec/docs-shared-agent.md, Edits by block index).
 * The document is the one of the 2026-11-13 evaluation, opened from a real docx.
 */

setModuleLang('en')

const TITLE_STYLE =
  '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/>' +
  '<w:rPr><w:sz w:val="56"/></w:rPr></w:style>'

const p = (text: string, style?: string) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`

const BODY = [
  p('Quarterly report', 'Title'),
  p('Summary', 'Heading1'),
  p('Acme Corp completed the migration of all regional offices this quarter.'),
  p('Revenue grew in every region.'),
  p('Budget', 'Heading1'),
  p('Spending stayed within the approved budget.'),
  p('Risks', 'Heading1'),
  p('Supplier delays may push the launch.'),
  p('Hiring is behind plan.'),
  p('Meeting notes', 'Heading1'),
  p('The next review is in March.'),
  p('- a list item', 'ListParagraph').replace(
    '<w:pPr>',
    '<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>',
  ),
].join('')

const editors = new Set<Editor>()
afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors.clear()
})

async function open(withList = false): Promise<Editor> {
  const body = withList ? BODY : BODY.slice(0, BODY.lastIndexOf('<w:p>'))
  const parsed = await parseDocx(
    await buildDocx({ bodyXml: body, extraStylesXml: TITLE_STYLE, withNumbering: withList }),
  )
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  editors.add(editor)
  return editor
}

/** blocks whose first run carries the given font */
function blocksWithFont(editor: Editor, family: string): number[] {
  const out: number[] = []
  editor.state.doc.forEach((node, _offset, index) => {
    let hit = false
    node.descendants((child) => {
      if (child.isText && child.marks.some((m) => m.attrs.fontAscii === family)) hit = true
    })
    if (hit) out.push(index)
  })
  return out
}

describe('apply_ops changed-block list', () => {
  it('apply_ops tells the model which blocks a targeted op changed', async () => {
    const editor = await open()
    expect(editor.state.doc.child(4).type.name).toBe('docHeading')
    const exec = await executeTool(
      editor,
      {
        id: 't',
        name: 'apply_ops',
        input: {
          ops: [
            { op: 'setFont', target: { nodeType: 'docHeading' }, color: '#1F3864' },
            {
              op: 'setFont',
              target: { blockIndexes: [2, 3, 4, 7, 8, 10] },
              fontFamily: 'Georgia',
              fontSize: 11,
            },
          ],
        },
      },
      { bullet: null, ordered: null },
    )
    expect(exec.output).toContain(
      'op #0 setFont changed blocks 1 (heading 1 "Summary"), 4 (heading 1 "Budget"), 6 (heading 1 "Risks"), 9 (heading 1 "Meeting notes")',
    )
    expect(exec.output).toContain(
      'op #1 setFont changed blocks 2 (paragraph "Acme Corp completed the migrat…"), 3 (paragraph "Revenue grew in every region."), 4 (heading 1 "Budget"),',
    )
    // the dock receipt stays the translated count
    expect(exec.summary).toBe(
      'Updated text style on 4 paragraph(s);Updated text style on 6 paragraph(s)',
    )
  })

  it('the changed-block list stops at 12 and counts the rest', async () => {
    const editor = await open()
    for (let i = 0; i < 9; i++) {
      editor.commands.insertContentAt(editor.state.doc.content.size, {
        type: 'docParagraph',
        content: [{ type: 'text', text: `Extra ${i}` }],
      })
    }
    const outcome = executeOps(editor, [
      { op: 'setFont', target: { blockIndexes: [...Array(20).keys()] }, italic: true },
    ])
    expect(outcome.ok, outcome.error).toBe(true)
    expect(editor.state.doc.childCount).toBe(20)
    expect(outcome.blockReport).toMatch(/^op #0 setFont changed blocks 0 \(paragraph, style Title/)
    expect(outcome.blockReport).toContain('11 (paragraph "Extra 0")')
    expect(outcome.blockReport).not.toContain('12 (')
    expect(outcome.blockReport).toMatch(/ and 8 more$/)
  })

  it('ops that add, remove or move blocks are not listed', async () => {
    const editor = await open()
    const outcome = executeOps(editor, [{ op: 'deleteBlocks', target: { blockIndexes: [10] } }])
    expect(outcome.ok, outcome.error).toBe(true)
    expect(outcome.blockReport ?? '').toBe('')
  })
})

describe('nodeType docParagraph', () => {
  it('nodeType docParagraph targets body paragraphs and the title, not headings or list items', async () => {
    const editor = await open(true)
    expect(editor.state.doc.child(11).type.name).toBe('docListItem')
    const outcome = executeOps(editor, [
      { op: 'setFont', target: { nodeType: 'docParagraph' }, fontFamily: 'Georgia' },
    ])
    expect(outcome.ok, outcome.error).toBe(true)
    // the Title style has no heading or outline level, so the title is a paragraph
    expect(blocksWithFont(editor, 'Georgia')).toEqual([0, 2, 3, 5, 7, 8, 10])
  })

  it('combined with blockIndexes, it leaves the title and the headings out', async () => {
    const editor = await open(true)
    const outcome = executeOps(editor, [
      {
        op: 'setFont',
        target: { nodeType: 'docParagraph', blockIndexes: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
        fontFamily: 'Georgia',
      },
    ])
    expect(outcome.ok, outcome.error).toBe(true)
    expect(blocksWithFont(editor, 'Georgia')).toEqual([2, 3, 5, 7, 8, 10])
  })

  it('the ops guide steers all body text to nodeType docParagraph', async () => {
    const OPS_GUIDE = (await import('@gladoffice/docs-core/ai/protocol')).opsGuide()
    expect(OPS_GUIDE).toContain('"Set all body text to Georgia 11 pt"')
    expect(OPS_GUIDE).toContain('{"nodeType":"docParagraph"}')
    expect(OPS_GUIDE).toMatch(/a heading is not a docParagraph/)
    expect(OPS_GUIDE).toMatch(/title is a paragraph too/)
  })
})
