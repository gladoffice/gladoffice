// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Align Left, Center and Right on a floating run picture (docs/spec/docs-picture-tab-ui.md).
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { drawingRunImage } from '@gladoffice/docx-engine'
import { editorExtensions } from '../src/editor/extensions'
import { alignRunPicture, runPictureAlignment } from '../src/editor/extensions/run-picture-move'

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

it('a run picture in line with text has no alignment', () => {
  const editor = pictureEditor(INLINE)
  expect(runPictureAlignment(editor.view)).toBeNull()
  expect(alignRunPicture(editor.view, 'center')).toBe(false)
  expect(String(picture(editor).attrs.xml)).toBe(INLINE)
})
