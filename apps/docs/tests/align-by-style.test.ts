// SPDX-License-Identifier: Apache-2.0
// Align Left on what a style centres (docs/spec/docs-ribbon-ui.md, the alignment buttons).
import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { expect, it, vi } from 'vitest'
import { executeOps } from '@gladoffice/docs-core/ai/ops'
import { setSelectionAlign } from '@gladoffice/docs-core/editor/direction'
import { setCellAlignment } from '@gladoffice/docs-core/editor/table-ops'
import { mountHfEditor } from '@gladoffice/docs-core/editor/hf-editor'
import { homeCommandDefinitions } from '../src/renderer/home-commands'
import { paragraphGroupState } from '../src/renderer/paragraph-group'
import { applyParagraphDraft, paragraphDraft } from '../src/renderer/paragraph-dialog-model'
import { after, editAndSave, run, saved } from './helpers/checked-save'

type Parsed = Parameters<Parameters<typeof editAndSave>[1]>[1]

const STYLES =
  '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:pPr><w:jc w:val="center"/></w:pPr></w:style>' +
  '<w:style w:type="table" w:styleId="Calendar"><w:name w:val="Calendar"/><w:tblStylePr w:type="firstRow"><w:pPr><w:jc w:val="center"/></w:pPr></w:tblStylePr></w:style>' +
  '<w:style w:type="table" w:styleId="Mixed"><w:name w:val="Mixed"/><w:pPr><w:jc w:val="left"/></w:pPr><w:tblStylePr w:type="firstRow"><w:pPr><w:jc w:val="center"/></w:pPr></w:tblStylePr></w:style>'
const TITLE = `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>${run('Head')}</w:p>`
const cellOf = (paragraph: string, style = '') =>
  `<w:tbl><w:tblPr>${style}<w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${paragraph}</w:tc></w:tr></w:tbl><w:p/>`
const LEFT = '<w:jc w:val="left"/>'

/** `act` with the caret in "Head" and the file's styles where the app keeps them */
async function savedAfter(bodyXml: string, act: (editor: Editor, parsed: Parsed) => void) {
  const out = await editAndSave({ bodyXml, extraStylesXml: STYLES }, (editor, parsed) => {
    editor.storage.listNumbering.styles = parsed.styles
    const at = after(editor, 'Head')
    if (at > 0) editor.commands.setTextSelection(at)
    act(editor, parsed)
  })
  return saved(out).xml
}

it('Align Left, the Paragraph dialog and the agent write left on a paragraph its style centres', async () => {
  const button = (editor: Editor) => void setSelectionAlign(editor, 'left')
  const dialog = (editor: Editor, parsed: Parsed) => {
    const draft = paragraphDraft(editor, parsed.styles)
    expect(draft.align).toBe('center')
    applyParagraphDraft(editor, { ...draft, align: 'left' }, new Set(['align']))
  }
  const agent = (editor: Editor) =>
    void executeOps(editor, [
      { op: 'setParagraphFormat', target: { blockIndexes: [0] }, align: 'left' },
    ])
  for (const act of [button, dialog, agent]) expect(await savedAfter(TITLE, act)).toContain(LEFT)
})

it('Align Left writes nothing where no style names an alignment', async () => {
  const plain = `<w:p><w:pPr><w:jc w:val="right"/></w:pPr>${run('Head')}</w:p>`
  expect(await savedAfter(plain, (editor) => setSelectionAlign(editor, 'left'))).not.toContain(
    'w:jc',
  )
})

it('a cell takes left over the style of its text and of its table', async () => {
  const act = (editor: Editor, parsed: Parsed) =>
    void setCellAlignment('top', 'left', parsed.styles)(editor.state, editor.view.dispatch)
  expect(await savedAfter(cellOf(TITLE), act)).toContain(LEFT)
  for (const style of ['Calendar', 'Mixed']) {
    const table = cellOf(`<w:p>${run('Head')}</w:p>`, `<w:tblStyle w:val="${style}"/>`)
    expect(await savedAfter(table, act)).toContain(LEFT)
  }
  expect(await savedAfter(cellOf(`<w:p>${run('Head')}</w:p>`), act)).not.toContain('w:jc')
})

it('the controls show the side the table style gives the cell, as the page does', async () => {
  const sides = async (paragraph: string, style: string) => {
    let shown: unknown[] = []
    await savedAfter(
      cellOf(paragraph, `<w:tblStyle w:val="${style}"/><w:tblLook w:firstRow="1"/>`),
      (editor, parsed) => {
        const cell = editor.view.dom.querySelector<HTMLElement>('th, td')!
        const commands = homeCommandDefinitions({
          editor,
          target: () => editor,
          hasDocument: () => true,
          stylesVisible: () => false,
          marksVisible: () => false,
          showMarks: () => {},
        })
        shown = [
          cell.style.textAlign,
          paragraphGroupState(editor, editor).align,
          paragraphDraft(editor, parsed.styles).align,
          commands.find((c) => c.id.startsWith('align-') && c.checked?.())?.id,
        ]
      },
    )
    return shown
  }
  const plain = `<w:p>${run('Head')}</w:p>`
  const centred = ['center', 'center', 'center', 'align-center']
  for (const style of ['Calendar', 'Mixed']) expect(await sides(plain, style)).toEqual(centred)
  const own = `<w:p><w:pPr><w:jc w:val="right"/></w:pPr>${run('Head')}</w:p>`
  // the cell keeps the style's side for a paragraph beside it without its own
  expect(await sides(own, 'Calendar')).toEqual(['center', 'right', 'right', 'align-right'])
  const rtl = `<w:p><w:pPr><w:bidi/></w:pPr>${run('Head')}</w:p>`
  expect(await sides(rtl, 'Plain')).toEqual(['', 'right', 'right', 'align-right'])
})

it('a header line its style centres goes to the left', () => {
  const onCommit = vi.fn()
  const header = mountHfEditor(document.body.appendChild(document.createElement('div')), {
    value: {
      text: 'Head',
      paras: [{ styleId: 'Title', align: 'center', runs: [{ text: 'Head' }] }],
    },
    pageNo: '1',
    pageTotal: '1',
    spellcheck: false,
    onCommit,
    onExit: () => {},
  })
  setSelectionAlign(header.editor, 'left')
  header.exit()
  expect(onCommit.mock.calls[0]![0].paras[0]).toMatchObject({ styleId: 'Title', align: 'left' })
})

it('command search marks the alignment of the style', async () => {
  await savedAfter(TITLE, (editor) => {
    const commands = homeCommandDefinitions({
      editor,
      target: () => editor,
      hasDocument: () => true,
      stylesVisible: () => false,
      marksVisible: () => false,
      showMarks: () => {},
    })
    const marked = commands.filter((c) => c.id.startsWith('align-') && c.checked?.())
    expect(marked.map((c) => c.id)).toEqual(['align-center'])
  })
})

it('a picture its style centres goes to the left', async () => {
  const picture =
    '<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:drawing><wp:inline><wp:extent cx="952500" cy="952500"/><wp:docPr id="1" name="P"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="P"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
  const out = await editAndSave(
    { bodyXml: picture, extraStylesXml: STYLES, withImage: true },
    (editor) => {
      expect(editor.state.doc.child(0).attrs.imageAlign).toBe('center')
      editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)))
      setSelectionAlign(editor, 'left')
    },
  )
  expect(saved(out).xml).toContain(LEFT)
})
