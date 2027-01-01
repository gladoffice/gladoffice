// SPDX-License-Identifier: Apache-2.0
// The words beside an anchored text box are text like any other, and the box keeps its place
// among them (docs/spec/docs-page-pieces.md, Words beside an anchored text box).
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import {
  compareBlocks,
  parseDocx,
  readSections,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
import { expect, it } from 'vitest'
import type { Editor } from '@tiptap/core'
import { executeOps } from '@gladoffice/docs-core/ai/ops'
import { loadMoreOps } from '@gladoffice/docs-core/ai/more-op-catalog'
import { placesLeft } from '@gladoffice/docs-core/ai/find-places'
import { exportContent } from '@gladoffice/docs-core/export-content'
import { setFloatingWrap } from '@gladoffice/docs-core/editor/floating-z-order'
import { selectedPicture, setPictureAttrs } from '@gladoffice/docs-core/editor/run-picture'
import { measureBlocks } from '@gladoffice/docs-core/pagination'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocOptions } from '@gladoffice/docs-core/editor/convert'
import { cloneBlockHtml } from '../src/renderer/pagination-preview-model'
import { exported, opened } from './export-harness'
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

const reword = (text: string) => (box: TextboxDisplay) => ({
  ...box,
  paras: [{ ...box.paras[0]!, runs: [{ text }] }],
})
const reopened = async ({ bytes }: { bytes: Uint8Array }) => (await parseDocx(bytes)).blocks

it('an edit in the box with Track Changes on is one box with its new text', async () => {
  const out = saved(
    await editAndSave(body(), (editor) => {
      Object.assign(editor.storage.trackChanges, { enabled: true, author: 'Ann' })
      editBox(editor, reword('Revised'))
      const { document } = exportContent(editor.getJSON())
      expect(JSON.stringify(document.content!.slice(0, 2))).not.toContain('In the box')
    }),
  )
  expect(count(out.xml, '<w:txbxContent>')).toBe(1)
  expect(out.xml).not.toMatch(/In the box|<w:(ins|del) /)
  expect((await reopened(out))[0]!.type).toBe('paragraph')
})

it('an edited box cut and pasted into a table cell keeps its edit', async () => {
  const cell = `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="6000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="6000" w:type="dxa"/></w:tcPr><w:p>${run('Cell')}</w:p></w:tc></w:tr></w:tbl>`
  const { xml } = saved(
    await editAndSave(body() + cell + `<w:p>${run('End')}</w:p>`, (editor) => {
      editBox(editor, reword('Revised'))
      const at = boxPos(editor)
      const node = editor.state.doc.nodeAt(at)!
      editor.view.dispatch(editor.state.tr.delete(at, at + 1))
      editor.view.dispatch(editor.state.tr.insert(after(editor, 'Cell'), node))
    }),
  )
  expect(xml).toMatch(/<w:tc>[^]*Revised[^]*<\/w:tc>/)
  expect(xml).not.toContain('In the box')
})

it('only what was changed of the box changes in its drawing', async () => {
  const ranked = (rank: number) => para().replace('251659264', String(rank))
  const fill = saved(
    await editAndSave(ranked(1) + ranked(2).replace('id="7"', 'id="8"'), (editor) =>
      editBox(editor, (box) => ({ ...box, fill: 'FF0000' })),
    ),
  ).xml
  expect([...fill.matchAll(/relativeHeight="(\d+)"/g)].map((m) => m[1])).toEqual(['1', '2'])
  const apart = (xml: string) => xml.replaceAll('"114300"', '"304800"')
  const moved = saved(
    await editAndSave(apart(body()), (editor) =>
      editBox(editor, (box) => ({ ...box, offsetYEmu: 381000 })),
    ),
  ).xml
  expect(moved).toContain(
    apart(boxRun(SQUARE)).replace('>190500</wp:posOffset>', '>381000</wp:posOffset>'),
  )
})

it('a box put on the other side is there when the file is opened again', async () => {
  const out = saved(
    await editAndSave(body(), (editor) => {
      select(editor)
      setFloatingWrap(editor, 'square-right')
    }),
  )
  const [block] = await reopened(out)
  expect(block!.runs!.find((each) => each.image)!.image!.box!.wrapSide).toBe('right')
})

it('words typed before a box that text runs round stay editable', async () => {
  const out = saved(await editAndSave(body(), (editor) => type(editor, 1, 'New ')))
  expect(out.xml.indexOf('<w:drawing>')).toBeLessThan(out.xml.indexOf('New '))
  const [block] = await reopened(out)
  expect(block!.runs!.map((each) => each.text).join('')).toBe('New Words beside the box')
})

it('arranging the selected words leaves a box outside the selection alone', async () => {
  await loadMoreOps()
  await editAndSave(body(), (editor) => {
    const before = editor.state.doc.nodeAt(boxPos(editor))!.attrs.z
    const from = after(editor, 'Words', 0)
    editor.commands.setTextSelection({ from, to: from + 5 })
    executeOps(editor, [{ op: 'arrangeObject', target: { scope: 'selection' }, order: 'front' }])
    expect(editor.state.doc.nodeAt(boxPos(editor))!.attrs.z).toBe(before)
  })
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

it('a page end does not cut the words that run round a box', async () => {
  for (const [wrap, whole] of [
    [SQUARE, true],
    [BAND, true],
    [NONE, undefined],
  ] as const)
    await editAndSave(body(wrap), (editor) => {
      const flow = editor.view.dom
      for (const el of flow.children)
        el.getBoundingClientRect = () => new DOMRect(0, el === flow.firstChild ? 0 : 200, 600, 200)
      const { blocks } = measureBlocks(flow, 0, 1)
      expect(blocks.map((block) => block.keepLines)).toEqual([whole, undefined])
    })
})

it.each(Object.entries(KINDS))(
  'the words beside a %s box are in their paragraph on a printed sheet and in an HTML export',
  async (_, wrap) => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: body(wrap) }))
    const { editor, ctx } = await opened(
      blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed)),
      undefined,
      parsed,
    )
    const paragraph = editor.view.dom.querySelector<HTMLElement>(':scope > p')!
    const sheet = document.createElement('div')
    sheet.innerHTML = cloneBlockHtml(paragraph, 0)
    const { page } = await exported(ctx)
    for (const root of [sheet, page]) {
      const own = [...root.querySelectorAll('*')].filter((el) =>
        el.textContent!.includes('Words beside the box'),
      )
      // the innermost element with all of the words holds the box too, and is the whole paragraph
      const around = own.at(-1)!
      expect(around.textContent).toContain('In the box')
      expect(around.textContent).not.toContain('Last line')
    }
    expect(sheet.children).toHaveLength(1)
  },
)

it('two boxes, a box placed from the page, a turned one and one off the line grid stay a locked block', async () => {
  const page = boxRun(SQUARE).replace('relativeFrom="paragraph"', 'relativeFrom="page"')
  const turned = boxRun(SQUARE).replace('<a:xfrm>', '<a:xfrm rot="1800000">')
  const two = boxRun(SQUARE) + boxRun(SQUARE).replace('id="7"', 'id="8"')
  const offGrid = `<w:pPr><w:snapToGrid w:val="0"/></w:pPr>${boxRun(SQUARE)}`
  for (const boxes of [two, page, turned, offGrid])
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
