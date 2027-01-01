// SPDX-License-Identifier: Apache-2.0
// The words beside an anchored text box are text like any other, and the box keeps its place
// among them (docs/spec/docs-page-pieces.md, Words beside an anchored text box).
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { compareBlocks, parseDocx, type TextboxDisplay } from '@gladoffice/docx-engine'
import { expect, it } from 'vitest'
import type { Editor } from '@tiptap/core'
import { executeOps } from '@gladoffice/docs-core/ai/ops'
import { loadMoreOps } from '@gladoffice/docs-core/ai/more-op-catalog'
import { placesLeft } from '@gladoffice/docs-core/ai/find-places'
import { exportContent } from '@gladoffice/docs-core/export-content'
import { setFloatingWrap } from '@gladoffice/docs-core/editor/floating-z-order'
import { selectedPicture, setPictureAttrs } from '@gladoffice/docs-core/editor/run-picture'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const boxRun = (wrap: string, text = 'In the box') =>
  '<w:r><w:rPr><w:noProof/></w:rPr>' +
  '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
  '<mc:Choice Requires="wps"><w:drawing>' +
  '<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="251659264" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
  '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>95250</wp:posOffset></wp:positionH>' +
  '<wp:positionV relativeFrom="paragraph"><wp:posOffset>190500</wp:posOffset></wp:positionV>' +
  `<wp:extent cx="1905000" cy="952500"/>${wrap}<wp:docPr id="7" name="Text Box 7"/>` +
  '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
  '<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr txBox="1"/>' +
  '<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="952500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
  '<a:solidFill><a:srgbClr val="F5F5F5"/></a:solidFill></wps:spPr>' +
  `<wps:txbx><w:txbxContent><w:p>${run(text)}</w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>` +
  '</a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice></mc:AlternateContent></w:r>'

const SQUARE = '<wp:wrapSquare wrapText="bothSides"/>'
const NONE = '<wp:wrapNone/>'
const BAND = '<wp:wrapTopAndBottom/>'
const KINDS = { square: SQUARE, none: NONE, band: BAND }

const PPR = '<w:pPr><w:spacing w:before="120"/></w:pPr>'
const para = (wrap = SQUARE) =>
  `<w:p>${PPR}${boxRun(wrap)}${run('Words beside')}${run(' the box')}</w:p>`
const body = (wrap?: string) => `${para(wrap)}<w:p>${run('Last line')}</w:p>`

const type = (editor: Editor, at: number, text: string) =>
  editor.view.dispatch(editor.state.tr.insertText(text, at))

const count = (xml: string, part: string) => xml.split(part).length - 1

function boxPos(editor: Editor): number {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'docInlineImage' && node.attrs.textboxes) at = pos
  })
  expect(at).toBeGreaterThanOrEqual(0)
  return at
}

const select = (editor: Editor) =>
  editor.view.dispatch(
    editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, boxPos(editor))),
  )

function editBox(editor: Editor, edit: (box: TextboxDisplay) => TextboxDisplay) {
  const at = boxPos(editor)
  const node = editor.state.doc.nodeAt(at)!
  const [box] = node.attrs.textboxes as TextboxDisplay[]
  editor.view.dispatch(setPictureAttrs(editor.state.tr, at, node, { textboxes: [edit(box!)] }))
}

it.each(Object.entries(KINDS))(
  'a paragraph with a %s text box that is only opened and saved keeps its bytes',
  async (_, wrap) => {
    const { xml } = saved(
      await editAndSave(body(wrap), (editor) => {
        expect(editor.state.doc.child(0).type.name).toBe('docParagraph')
        expect(editor.state.doc.child(0).textContent).toBe('Words beside the box')
        type(editor, after(editor, 'Last line'), '!')
      }),
    )
    expect(xml).toContain(para(wrap))
    expect(xml).toContain('Last line!')
  },
)

it.each(Object.entries(KINDS))(
  'an edit of the words keeps the %s box, its anchor, its wrap and its text',
  async (_, wrap) => {
    const { xml } = saved(
      await editAndSave(body(wrap), (editor) => type(editor, after(editor, 'Words'), ' new')),
    )
    expect(xml).toContain(PPR + boxRun(wrap))
    expect(xml).toContain('Words new beside')
    expect(count(xml, '<w:txbxContent>')).toBe(1)
  },
)

it('Enter before the words keeps the box once', async () => {
  const { xml } = saved(
    await editAndSave(body(), (editor) => {
      editor.commands.setTextSelection(after(editor, 'Words', 0))
      editor.commands.splitBlock()
    }),
  )
  expect(count(xml, boxRun(SQUARE))).toBe(1)
  expect(xml).toContain('Words beside')
})

it('a box deleted with Track Changes on is a tracked run', async () => {
  const { xml } = saved(
    await editAndSave(body(), (editor) => {
      Object.assign(editor.storage.trackChanges, { enabled: true, author: 'Ann' })
      select(editor)
      editor.commands.deleteSelection()
    }),
  )
  expect(xml).toMatch(/<w:del [^>]*w:author="Ann"[^>]*><w:r>(?:(?!<\/w:del>)[^])*<w:txbxContent>/)
  expect(count(xml, '<w:txbxContent>')).toBe(1)
  expect(xml).toContain('Words beside')
})

it('an edit of the text in the box changes only that text', async () => {
  const { xml } = saved(
    await editAndSave(body(), (editor) =>
      editBox(editor, (box) => ({
        ...box,
        paras: [{ ...box.paras[0]!, runs: [{ text: 'New' }] }],
      })),
    ),
  )
  expect(xml).toContain('New</w:t>')
  expect(xml).not.toContain('In the box')
  expect(xml).toContain(SQUARE)
  expect(xml).toContain('<wp:posOffset>95250</wp:posOffset>')
  expect(xml).toContain(`${run('Words beside')}${run(' the box')}</w:p>`)
})

it('a new picture in the box is saved with its bytes', async () => {
  const base64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg=='
  const { xml } = saved(
    await editAndSave(body(), (editor) =>
      editBox(editor, (box) => ({
        ...box,
        paras: [
          ...box.paras,
          {
            runs: [
              {
                text: '',
                image: {
                  dataUrl: `data:image/png;base64,${base64}`,
                  xml: '',
                  newImage: { base64, mime: 'image/png', widthPx: 2, heightPx: 2 },
                },
              },
            ],
          },
        ],
      })),
    ),
  )
  expect(xml).toMatch(/<w:txbxContent>[^]*<a:blip [^>]*r:embed="rId[^]*<\/w:txbxContent>/)
  expect(xml).not.toContain('glad:')
})

it('wrap, fill, size and place of the box are saved', async () => {
  const { xml } = saved(
    await editAndSave(body(), (editor) => {
      select(editor)
      setFloatingWrap(editor, 'front')
      expect(selectedPicture(editor.state)?.attrs.imageWrap).toBe('front')
      editBox(editor, (box) => ({
        ...box,
        fill: 'FF0000',
        widthPx: 300,
        offsetXEmu: 0,
        offsetYEmu: 9525,
      }))
    }),
  )
  expect(xml).toContain(NONE)
  expect(xml).toContain('FF0000')
  expect(xml).toContain('<wp:extent cx="2857500"')
  expect(xml).toMatch(/<wp:positionV relativeFrom="paragraph"><wp:posOffset>9525</)
  expect(xml).toContain('Words beside')
})

it('a letter typed while the box is selected goes behind it', async () => {
  const { xml } = saved(
    await editAndSave(body(), (editor) => {
      select(editor)
      const { from, to } = editor.state.selection
      const handled = editor.view.someProp('handleTextInput', (typed) =>
        typed(editor.view, from, to, 'X', () => editor.state.tr),
      )
      expect(handled).toBe(true)
      expect(editor.state.selection).toBeInstanceOf(TextSelection)
    }),
  )
  expect(xml).toContain('<w:txbxContent>')
  expect(xml).toMatch(/<w:t[^>]*>X/)
})

it('two boxes, and a box placed from the page, stay a locked block', async () => {
  const page = boxRun(SQUARE).replace('relativeFrom="paragraph"', 'relativeFrom="page"')
  for (const boxes of [boxRun(SQUARE) + boxRun(SQUARE).replace('id="7"', 'id="8"'), page])
    saved(
      await editAndSave(
        `<w:p>${run('First')}</w:p><w:p>${boxes}${run('Words')}</w:p>`,
        (editor) => {
          expect(editor.state.doc.child(1).type.name).toBe('docProtected')
        },
      ),
    )
})

it('find, export, arrange and compare still see the text in the box', async () => {
  await loadMoreOps()
  saved(
    await editAndSave(body(), (editor) => {
      const left = placesLeft(editor.state.doc, [], (line) => line.textContent.includes('In the'))
      expect(left).toMatchObject([{ kind: 'textBox' }])
      const { document } = exportContent(editor.getJSON())
      const words = document.content!.map((block) =>
        (block.content ?? []).map((each) => each.text ?? '').join(''),
      )
      expect(words).toEqual(['Words beside the box', 'In the box', 'Last line'])
      const order = { op: 'arrangeObject', target: { blockIndexes: [0] }, order: 'front' }
      expect(executeOps(editor, [order]).ok).toBe(true)
    }),
  )
  const [a, b] = await Promise.all(
    [body(), body().replace('In the box', 'In the new box')].map(async (bodyXml) =>
      parseDocx(await buildDocx({ bodyXml })),
    ),
  )
  expect(compareBlocks(a as never, b as never).summary.changedParagraphs).toBe(1)
})
