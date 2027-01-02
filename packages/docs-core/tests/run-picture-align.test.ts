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
import { PICTURE_MOVED, type Attrs } from '../src/editor/run-picture'
import { floatFlowChangedMeta } from '../src/editor/pagination-gaps/gap-plugins'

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
// the picture's style as drawn: jsdom drops margins with a var() once the style is written
const drawnStyle = (editor: Editor) =>
  String((picture(editor).type.spec.toDOM!(picture(editor)) as [string, Attrs])[1].style)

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
  const style = drawnStyle(editor)
  expect(style).toContain(
    'margin-left:calc(100.0px - var(--pic-page,var(--doc-margin-left,0px)) - var(--pic-ind,0px))',
  )
  // the narrow-sliver guard measures the room on its right from the page edge too
  expect(style).toMatch(
    /100% - [\d.]+px \+ var\(--pic-page,var\(--doc-margin-left,0px\)\) \+ var\(--pic-ind,0px\)/,
  )
})

it('a page-relative run picture is drawn from the page edge in a later text column', async () => {
  const editor = pictureEditor(FLOATING.replace('relativeFrom="margin"', 'relativeFrom="page"'))
  const paper = document.createElement('div')
  paper.className = 'page-wrap'
  const host = editor.view.dom.parentElement!
  host.replaceWith(paper)
  paper.append(host)
  // the paragraph is in the second column, 450 px from the page's edge (a 100 px margin
  // and a 350 px first column with its gap)
  vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (
    this: HTMLElement,
  ) {
    const [left, width] = this.matches('img') ? [450, 200] : this === paper ? [0, 800] : [450, 250]
    return { left, width, top: 50, height: 100, right: left + width, bottom: 150 } as DOMRect
  })
  await vi.dynamicImportSettled()
  editor.view.dispatch(editor.state.tr)
  const img = editor.view.dom.querySelector('img')!
  expect(img.style.getPropertyValue('--pic-page')).toBe('450px')
  // the page offset counts back from the paragraph's column, not from the first column
  expect(alignRunPicture(editor.view, 'left')).toBe(true)
  expect(String(picture(editor).attrs.xml)).toContain(
    '<wp:positionH relativeFrom="page"><wp:posOffset>4286250</wp:posOffset></wp:positionH>',
  )
  // drawn from there: the read distance replaces the left margin
  expect(drawnStyle(editor)).toContain('650.0px + var(--pic-page,var(--doc-margin-left,0px))')
})

// `meanwhile` runs after the mouseup and before the lazily loaded move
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

it('a move into another paragraph tells the linked tab where the picture went', async () => {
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

// The column is 600 px wide from x 100; `para` gives the paragraph's indents as laid out
// (jsdom resolves neither logical margins nor list variables) and the picture's left edge.
async function indentedEditor(
  block: Record<string, unknown>,
  para: { marginLeft?: number; paddingLeft?: number; marginRight?: number },
  imgLeft: number,
) {
  const editor = pictureEditor(FLOATING)
  editor.commands.setContent({
    type: 'doc',
    content: [
      {
        ...block,
        content: [
          { type: 'text', text: 'Logo ' },
          {
            type: 'docInlineImage',
            attrs: { ...drawingRunImage(FLOATING, 'data:image/png;base64,AAAA') },
          },
        ],
      },
    ],
  })
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 6)))
  const [ml, pl, mr] = [para.marginLeft ?? 0, para.paddingLeft ?? 0, para.marginRight ?? 0]
  const real = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) =>
    el.parentElement === editor.view.dom
      ? ({
          marginLeft: `${ml}px`,
          marginRight: `${mr}px`,
          paddingLeft: `${pl}px`,
          paddingRight: '0px',
          borderLeftWidth: '0px',
          borderRightWidth: '0px',
        } as CSSStyleDeclaration)
      : real(el, pseudo),
  )
  vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (
    this: HTMLElement,
  ) {
    const [left, width] = this.matches('img') ? [imgLeft, 200] : [100 + ml, 600 - ml - mr]
    return { left, width, top: 50, height: 100, right: left + width, bottom: 150 } as DOMRect
  })
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue(null)
  const relayouts: unknown[] = []
  editor.on('transaction', ({ transaction }) => {
    if (transaction.getMeta(floatFlowChangedMeta)) relayouts.push(transaction)
  })
  // the indents are read once their code has loaded
  await vi.dynamicImportSettled()
  return { editor, relayouts }
}

const nudge = async (editor: Editor) => {
  const key = new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true })
  expect(editor.view.someProp('handleKeyDown', (f) => f(editor.view, key))).toBe(true)
  await vi.dynamicImportSettled()
}

it('Align and a nudge on an indented run picture write their offset from the column', async () => {
  // a 48 px indent: the picture is drawn at the column start, 48 px left of the text
  const { editor } = await indentedEditor(
    { type: 'docParagraph', attrs: { indentLeft: 720 } },
    { marginLeft: 48 },
    100,
  )
  expect(runPictureAlignment(editor.view)).toBe('left')
  await nudge(editor)
  expect(picture(editor).attrs.offsetXEmu).toBe(9525)
  expect(alignRunPicture(editor.view, 'right')).toBe(true)
  expect(picture(editor).attrs.offsetXEmu).toBe(400 * 9525)
  expect(alignRunPicture(editor.view, 'left')).toBe(true)
  expect(picture(editor).attrs.offsetXEmu).toBe(0)
})

it('a run picture in a list item moves and aligns from the column', async () => {
  // a list item indents by its padding, inside a box that starts at the column
  const { editor } = await indentedEditor(
    { type: 'docListItem', attrs: { kind: 'bullet', numId: '1', ilvl: 0 } },
    { paddingLeft: 48 },
    148,
  )
  await nudge(editor)
  expect(picture(editor).attrs.offsetXEmu).toBe(49 * 9525)
  expect(alignRunPicture(editor.view, 'center')).toBe(true)
  expect(picture(editor).attrs.offsetXEmu).toBe(200 * 9525)
})

it("an indented paragraph's indent is taken off where its run picture is drawn", async () => {
  const { editor, relayouts } = await indentedEditor(
    { type: 'docParagraph', attrs: { indentLeft: 720 } },
    { marginLeft: 48, paddingLeft: 6, marginRight: 24 },
    100,
  )
  // the first indents read after their code loads lay the pages out again
  expect(relayouts).toHaveLength(1)
  const img = () => editor.view.dom.querySelector('img')!
  // a float sits in the paragraph's content box: its margin, padding and border
  expect(img().style.getPropertyValue('--pic-ind')).toBe('54px')
  expect(img().style.getPropertyValue('--pic-ind-r')).toBe('24px')
  // a redrawn picture takes them at once
  expect(alignRunPicture(editor.view, 'left')).toBe(true)
  expect(img().style.getPropertyValue('--pic-ind')).toBe('54px')
  expect(relayouts).toHaveLength(1)
  expect(drawnStyle(editor)).toContain('margin-left:calc(0.0px - var(--pic-ind,0px))')
})

it("a column-aligned picture is drawn at the column's start", async () => {
  const { editor } = await indentedEditor(
    { type: 'docParagraph', attrs: { indentLeft: 720 } },
    { marginLeft: 48 },
    100,
  )
  // a wrap change writes the place aligned in the column
  const xml = FLOATING.replace('relativeFrom="margin"', 'relativeFrom="column"')
  editor.view.dispatch(
    editor.state.tr.setNodeMarkup(6, undefined, {
      ...drawingRunImage(xml, 'data:image/png;base64,AAAA'),
    }),
  )
  expect(drawnStyle(editor)).toContain('margin-left:calc(0.0px - var(--pic-ind,0px))')
})

it("a picture dropped beside a paragraph in another column counts its X from that column's start", async () => {
  const editor = pictureEditor(FLOATING)
  editor.commands.insertContentAt(editor.state.doc.content.size, {
    type: 'docParagraph',
    content: [{ type: 'text', text: 'Next' }],
  })
  const next = editor.state.doc.firstChild!.nodeSize
  const nextDom = editor.view.nodeDOM(next)
  // the next paragraph is another table cell's, whose column starts at x 400
  vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (
    this: HTMLElement,
  ) {
    const [left, width] = this.matches('img')
      ? [100, 200]
      : this === nextDom
        ? [400, 300]
        : [100, 600]
    return { left, width, top: 50, height: 100, right: left + width, bottom: 150 } as DOMRect
  })
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: next + 2, inside: -1 })
  await vi.dynamicImportSettled()
  expect(moveBy(editor.view, 350, 200, false, { pos: 6, node: picture(editor) })).toBe(true)
  expect(editor.state.doc.nodeAt(next)?.attrs.offsetXEmu).toBe(50 * 9525)
})

it('a picture counts its Y from above the space before of its paragraph, as Word does', async () => {
  const place = async (spaceBefore: number | null, leads = false) => {
    const editor = pictureEditor(
      FLOATING.replace('<wp:wrapSquare wrapText="bothSides"/>', '<wp:wrapNone/>'),
    )
    editor.view.dispatch(editor.state.tr.setNodeAttribute(0, 'spaceBefore', spaceBefore))
    await vi.dynamicImportSettled()
    const above = editor.view.dom
      .querySelector<HTMLElement>('.doc-anchor-origin')
      ?.style.getPropertyValue('--doc-space-above')
    vi.spyOn(editor.view, 'posAtCoords').mockReturnValue(null)
    if (leads) editor.view.dom.querySelector('p')!.classList.add('page-break-lead')
    const moved = moveBy(editor.view, 0, 20, false, { pos: 6, node: picture(editor) })
    return { above, moved, y: Number(picture(editor).attrs.offsetYEmu) }
  }
  const [plain, spaced] = [await place(null), await place(480)]
  expect([plain.above, spaced.above]).toEqual(['', '24pt'])
  expect([plain.moved, spaced.moved]).toEqual([true, true])
  expect(spaced.y - plain.y).toBe(24 * 12700)
  // at the top of a page, after a page break, that space is not drawn
  expect((await place(480, true)).y).toBe(plain.y)
})

it('a run picture in line with text has no alignment', () => {
  const editor = pictureEditor(INLINE)
  expect(runPictureAlignment(editor.view)).toBeNull()
  expect(alignRunPicture(editor.view, 'center')).toBe(false)
  expect(String(picture(editor).attrs.xml)).toBe(INLINE)
})
