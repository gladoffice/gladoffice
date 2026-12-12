// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Align Left, Center and Right on a floating run picture (docs/spec/docs-picture-tab-ui.md).
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { drawingRunImage } from '@gladoffice/docx-engine'
import { editorExtensions } from '../src/editor/extensions'
import {
  alignRunPicture,
  moveBy,
  runPictureAlignment,
} from '../src/editor/extensions/run-picture-move'
import { PICTURE_MOVED } from '../src/editor/run-picture'

const drawing = (placement: string) =>
  `<w:drawing>${placement}<wp:extent cx="1905000" cy="952500"/><a:graphic><a:graphicData>` +
  '<pic:pic><pic:spPr><a:xfrm><a:ext cx="1905000" cy="952500"/></a:xfrm></pic:spPr></pic:pic>' +
  `</a:graphicData></a:graphic>${placement.startsWith('<wp:anchor') ? '</wp:anchor>' : '</wp:inline>'}</w:drawing>`
const FLOATING = drawing(
  '<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" ' +
    'relativeHeight="251659264" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
    '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="margin"><wp:align>left</wp:align>' +
    '</wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>95250</wp:posOffset>' +
    '</wp:positionV><wp:wrapSquare wrapText="bothSides"/>',
)
const INLINE = drawing('<wp:inline>')

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  vi.restoreAllMocks()
})

function pictureEditor(xml: string) {
  const dataUrl = 'data:image/png;base64,AAAA'
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: [
            { type: 'text', text: 'Logo ' },
            { type: 'docInlineImage', attrs: { ...drawingRunImage(xml, dataUrl) } },
          ],
        },
      ],
    },
  })
  editors.push(editor)
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 6)))
  // the paragraph is 600 px wide from x 100, the 200 px picture sits at its left
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const [left, width] = this.matches('img') ? [100, 200] : [100, 600]
    return { left, width, top: 50, height: 100, right: left + width, bottom: 150 } as DOMRect
  })
  return editor
}

const picture = (editor: Editor) => editor.state.doc.firstChild!.child(1)

it('Align Center and Right place a floating run picture in its paragraph and keep its vertical position', () => {
  const editor = pictureEditor(FLOATING)
  expect(runPictureAlignment(editor.view)).toBe('left')
  expect(alignRunPicture(editor.view, 'center')).toBe(true)
  const xml = String(picture(editor).attrs.xml)
  expect(xml).toContain(
    '<wp:positionH relativeFrom="margin"><wp:posOffset>1905000</wp:posOffset></wp:positionH>',
  )
  expect(xml).toContain(
    '<wp:positionV relativeFrom="paragraph"><wp:posOffset>95250</wp:posOffset></wp:positionV>',
  )
  expect(xml.replace(/<wp:positionH\b[\s\S]*?<\/wp:positionH>/, '')).toBe(
    FLOATING.replace(/<wp:positionH\b[\s\S]*?<\/wp:positionH>/, ''),
  )
  expect(editor.state.selection).toBeInstanceOf(NodeSelection)
  expect(alignRunPicture(editor.view, 'right')).toBe(true)
  expect(picture(editor).attrs.offsetXEmu).toBe(3810000)
  // one undo step each
  editor.commands.undo()
  expect(picture(editor).attrs.offsetXEmu).toBe(1905000)
  editor.commands.undo()
  expect(String(picture(editor).attrs.xml)).toBe(FLOATING)
})

it('Align Left on a page-relative run picture writes its page offset and draws it there', () => {
  const editor = pictureEditor(FLOATING.replace('relativeFrom="margin"', 'relativeFrom="page"'))
  // the page starts 100 px left of the paragraph, as one margin
  const paper = document.createElement('div')
  paper.className = 'page-wrap'
  const host = editor.view.dom.parentElement!
  host.replaceWith(paper)
  paper.append(host)
  vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (
    this: HTMLElement,
  ) {
    const [left, width] = this.matches('img') ? [150, 200] : this === paper ? [0, 800] : [100, 600]
    return { left, width, top: 50, height: 100, right: left + width, bottom: 150 } as DOMRect
  })
  expect(alignRunPicture(editor.view, 'left')).toBe(true)
  expect(String(picture(editor).attrs.xml)).toContain(
    '<wp:positionH relativeFrom="page"><wp:posOffset>952500</wp:posOffset></wp:positionH>',
  )
  // drawn from the page edge: one margin back from the paragraph's start
  const style = String(editor.view.dom.querySelector('img')!.getAttribute('style'))
  // (jsdom joins the margins into one shorthand; the left one is last)
  expect(style).toMatch(/margin: [^;]* calc\(100\.0px - var\(--doc-margin-left,0px\)\);/)
  // the narrow-sliver guard measures the room on its right from the page edge too
  expect(style).toMatch(/100% - [\d.]+px \+ var\(--doc-margin-left,0px\)/)
})

/** the picture pressed and let go (dx, dy) pixels away, as the run picture plugin sees it;
 *  `meanwhile` runs between the mouseup and the lazy move */
async function drag(editor: Editor, dx: number, dy: number, meanwhile = () => {}) {
  const img = editor.view.dom.querySelector('img')!
  // jsdom has no hit testing (the behind-text picture search asks it)
  Object.assign(document, { caretRangeFromPoint: () => null, elementsFromPoint: () => [] })
  img.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 0, clientY: 0 }))
  delete (document as { caretRangeFromPoint?: unknown }).caretRangeFromPoint
  delete (document as { elementsFromPoint?: unknown }).elementsFromPoint
  window.dispatchEvent(new MouseEvent('mouseup', { clientX: dx, clientY: dy }))
  meanwhile()
  await vi.dynamicImportSettled()
}

it('a drag takes its picture at mouseup, before the move loads', async () => {
  const editor = pictureEditor(FLOATING)
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue(null)
  // the user selects text while the move loads
  await drag(editor, 10, 0, () =>
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 2))),
  )
  expect(picture(editor).attrs.offsetXEmu).toBe(95250)
})

it('a drag into another paragraph tells the linked tab where the picture went', async () => {
  const editor = pictureEditor(FLOATING)
  editor.commands.insertContentAt(editor.state.doc.content.size, {
    type: 'docParagraph',
    content: [{ type: 'text', text: 'Next' }],
  })
  const next = editor.state.doc.firstChild!.nodeSize
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: next + 2, inside: -1 })
  const moved: unknown[] = []
  editor.on('transaction', ({ transaction }) => {
    const meta = transaction.getMeta(PICTURE_MOVED)
    if (meta) moved.push(meta)
  })
  await drag(editor, 0, 200)
  // out of the first paragraph and in at the start of the next
  const to = next
  expect(editor.state.doc.nodeAt(to)?.type.name).toBe('docInlineImage')
  expect(editor.state.doc.firstChild!.childCount).toBe(1)
  expect(moved).toEqual([{ from: 6, to }])
})

it('a nudge within its paragraph is no move for the linked tab', async () => {
  const editor = pictureEditor(FLOATING)
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue(null)
  const moved: unknown[] = []
  editor.on('transaction', ({ transaction }) => {
    const meta = transaction.getMeta(PICTURE_MOVED)
    if (meta) moved.push(meta)
  })
  const key = new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true })
  expect(editor.view.someProp('handleKeyDown', (f) => f(editor.view, key))).toBe(true)
  await vi.dynamicImportSettled()
  expect(picture(editor).attrs.offsetXEmu).toBe(9525)
  expect(moved).toEqual([])
})

it('a late drag moves the picture that was dragged, and nothing once the document changed', () => {
  const editor = pictureEditor(FLOATING)
  const dragged = { pos: 6, node: picture(editor) }
  // another selection meanwhile does not take the move
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 2)))
  expect(moveBy(editor.view, 10, 0, true, dragged)).toBe(true)
  expect(picture(editor).attrs.offsetXEmu).toBe(95250)
  // the picture was changed since: the stale move does nothing
  expect(moveBy(editor.view, 10, 0, true, dragged)).toBe(false)
  expect(picture(editor).attrs.offsetXEmu).toBe(95250)
})

it("an arrow key is the editor's when the selected picture is not drawn", () => {
  const editor = pictureEditor(FLOATING)
  const key = () =>
    editor.view.someProp('handleKeyDown', (f) =>
      f(editor.view, new KeyboardEvent('keydown', { key: 'ArrowRight' })),
    ) ?? false
  expect(key()).toBe(true)
  vi.spyOn(editor.view, 'nodeDOM').mockReturnValue(null)
  expect(key()).toBe(false)
})

it('a run picture in line with text has no alignment', () => {
  const editor = pictureEditor(INLINE)
  expect(runPictureAlignment(editor.view)).toBeNull()
  expect(alignRunPicture(editor.view, 'center')).toBe(false)
  expect(String(picture(editor).attrs.xml)).toBe(INLINE)
})
