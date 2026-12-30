// SPDX-License-Identifier: Apache-2.0
/**
 * A picture alone in its paragraph (a picture block) keeps one frame of reference from the
 * drawing on the page to the drop and the saved anchor (docs-picture-tab-ui.md): X counts from
 * the base its anchor names, whatever the paragraph's indent.
 */
import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { buildShapeParagraphXml, parseDocx, saveDocx } from '@gladoffice/docx-engine'
import JSZip from 'jszip'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildDocx,
  IMAGE_PARAGRAPH_XML,
} from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { bringToFront, setFloatingWrap } from '@gladoffice/docs-core/editor/floating-z-order'
import { rasterPictureAttrs } from '@gladoffice/docs-core/editor/image-actions'
import { setPicturePlace } from '@gladoffice/docs-core/editor/picture-place'
import { setPictureAttrs } from '@gladoffice/docs-core/editor/run-picture'

const EMU = 9525
const COLUMN = 100
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

const position = (h: string, v: string) =>
  `<wp:simplePos x="0" y="0"/><wp:positionH ${h}</wp:positionH><wp:positionV ${v}</wp:positionV>`
const offset = (from: string, px: number) =>
  `relativeFrom="${from}"><wp:posOffset>${px * EMU}</wp:posOffset>`
const align = (from: string, value: string) =>
  `relativeFrom="${from}"><wp:align>${value}</wp:align>`

/** the fixture's picture paragraph, anchored */
const anchored = (h: string, v: string, wrap = '<wp:wrapSquare wrapText="bothSides"/>') =>
  IMAGE_PARAGRAPH_XML.replace(
    /<wp:inline[^>]*>/,
    '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251658240"' +
      ` behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">${position(h, v)}`,
  )
    .replace(/<\/wp:inline>/, '</wp:anchor>')
    .replace('<a:graphic ', `${wrap}<wp:docPr id="1" name="Picture 1"/><a:graphic `)

const text = (words: string) => `<w:p><w:r><w:t>${words}</w:t></w:r></w:p>`

let editor: Editor | undefined
afterEach(() => editor?.destroy())

async function open(pictureXml: string) {
  const source = await buildDocx({
    bodyXml: text('Before') + pictureXml + text('After'),
    withImage: true,
  })
  const parsed = await parseDocx(source)
  editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  return { editor, parsed }
}

const picture = (ed: Editor) => {
  let found: { pos: number; attrs: Record<string, unknown> } | undefined
  ed.state.doc.forEach((node, pos) => {
    if (node.type.name === 'docProtected') found = { pos, attrs: node.attrs }
  })
  return found!
}

/** the picture dragged by (dx, dy): it is drawn at (left, top) in a paragraph box at `line` whose
 *  left margin (its indent) is `indent`; the text paragraphs sit in the column at 40 and 300.
 *  `shifts`: how far the column layout moves the three blocks into their text column */
function drag(
  ed: Editor,
  {
    left,
    top = 100,
    line = top,
    width = 100,
    indent = 0,
    dx = 0,
    dy = 0,
  }: Record<string, number> & { left: number },
  drawn = '.doc-img-wrap',
  shifts = [0, 0, 0],
) {
  const tops = [40, 300]
  ed.state.doc.forEach((node, pos, index) => {
    const dom = ed.view.nodeDOM(pos) as HTMLElement
    const shift = shifts[index]!
    if (shift) dom.style.setProperty('--col-dx', `${shift}px`)
    if (node.type.name !== 'docParagraph') return
    const y = tops.shift()!
    dom.getBoundingClientRect = () => new DOMRect(COLUMN + shift, y, 600, 20)
  })
  const wrapper = ed.view.nodeDOM(picture(ed).pos) as HTMLElement
  // jsdom resolves no logical margins
  wrapper.style.marginLeft = `${indent}px`
  Object.defineProperty(wrapper, 'clientWidth', { value: 600 - indent })
  Object.defineProperty(wrapper.parentElement!, 'clientWidth', { value: 600 })
  wrapper.parentElement!.getBoundingClientRect = () => new DOMRect(COLUMN, 0, 600, 900)
  wrapper.getBoundingClientRect = () =>
    new DOMRect(COLUMN + shifts[1]! + indent, line, 600 - indent, 60)
  const box = wrapper.querySelector<HTMLElement>(drawn)!
  box.getBoundingClientRect = () => new DOMRect(left, top, width, 60)
  Object.defineProperty(box, 'offsetWidth', { value: 100 })
  const at = { bubbles: true, button: 0, clientX: left + 5, clientY: top + 5 }
  ;(wrapper.querySelector('.doc-move-handle') ?? box).dispatchEvent(new MouseEvent('mousedown', at))
  const to = { clientX: at.clientX + dx, clientY: at.clientY + dy }
  window.dispatchEvent(new MouseEvent('mousemove', to))
  window.dispatchEvent(new MouseEvent('mouseup', to))
}

async function savedAnchor(ed: Editor, parsed: Awaited<ReturnType<typeof parseDocx>>) {
  const plan = pmDocToSavePlan(ed.getJSON() as PmNode, parsed.blocks)
  const zip = await JSZip.loadAsync(await saveDocx(parsed, plan.saveBlocks))
  const xml = await zip.file('word/document.xml')!.async('string')
  const axis = (tag: string) => {
    const [, from, value] = new RegExp(
      `<wp:position${tag} relativeFrom="(\\w+)"><wp:(?:posOffset|align)>([-\\w]+)<`,
    ).exec(xml)!
    return [from, /\d/.test(value) ? Number(value) / EMU : value]
  }
  return { h: axis('H'), v: axis('V') }
}

describe('the frame of a picture block', () => {
  it('a picture dragged out of an indented paragraph lands where it is dropped', async () => {
    const { editor, parsed } = await open(
      IMAGE_PARAGRAPH_XML.replace('<w:p>', '<w:p><w:pPr><w:ind w:left="1440"/></w:pPr>'),
    )
    // drawn at the indent, 96 px into the column
    drag(editor, { left: COLUMN + 96, indent: 96, dx: 50 })
    expect(picture(editor).attrs.imageOffsetXEmu).toBe(146 * EMU)
    expect((await savedAnchor(editor, parsed)).h).toEqual(['column', 146])
  })

  it('a wrapped picture block placed from the page edge is drawn from it', async () => {
    const { editor } = await open(anchored(offset('page', 120), offset('paragraph', 0)))
    // jsdom drops a margin with a var(), so the node's own spec is read
    const node = editor.state.doc.nodeAt(picture(editor).pos)!
    const [, attrs] = node.type.spec.toDOM!(node) as unknown as [string, { style: string }]
    expect(attrs.style).toContain('margin-left:calc(120.0px - var(--pic-page,var(--doc-margin-left')
  })

  it('a picture block placed from the page keeps that base through a drag and its save', async () => {
    const { editor, parsed } = await open(anchored(offset('page', 120), offset('page', 200)))
    drag(editor, { left: 124, dx: 300, dy: 30 })
    expect(await savedAnchor(editor, parsed)).toEqual({ h: ['page', 420], v: ['page', 230] })
  })

  it.each(['margin', 'page'])(
    'a picture block aligned in the %s saves the place it is dragged to',
    async (from) => {
      const { editor, parsed } = await open(anchored(align(from, 'left'), align(from, 'top')))
      drag(editor, { left: COLUMN, dx: 40, dy: 10 })
      expect(await savedAnchor(editor, parsed)).toEqual({
        h: ['column', 40],
        v: ['paragraph', 70],
      })
    },
  )

  // two columns of 280 px, 320 px from edge to edge: the picture stands in the second one
  it.each([
    ['its own', [0, 320, 320], 40],
    ['the first', [0, 320, 0], -200],
  ])(
    'a picture in the second text column, dropped in %s, counts from that column',
    async (_, shifts, dx) => {
      const { editor, parsed } = await open(
        anchored(align('margin', 'left'), align('margin', 'top')),
      )
      drag(editor, { left: COLUMN + 320, dx, dy: 200 }, undefined, shifts)
      const column = shifts[2]!
      expect(await savedAnchor(editor, parsed)).toEqual({
        h: ['column', 320 + dx - column],
        v: ['paragraph', 0],
      })
    },
  )

  it('a picture aligned in the page and given the same place in the gallery is aligned in the margin', async () => {
    const { editor, parsed } = await open(anchored(align('page', 'right'), align('page', 'top')))
    editor.view.dispatch(
      editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, picture(editor).pos)),
    )
    setPicturePlace(editor, 'right', 'top')
    expect(await savedAnchor(editor, parsed)).toEqual({
      h: ['margin', 'right'],
      v: ['margin', 'top'],
    })
  })

  it('a dragged picture block with a base of its own for each axis is copied where it is', async () => {
    const { editor, parsed } = await open(
      anchored('relativeFrom="margin"><wp:align>center</wp:align>', offset('margin', 50)),
    )
    drag(editor, { left: COLUMN + 200, dx: 40, dy: 10 })
    const place = { h: ['column', 240], v: ['margin', 60] }
    expect(await savedAnchor(editor, parsed)).toEqual(place)
    const { pos, attrs } = picture(editor)
    const copied = { ...attrs, docxIndex: null, copyOf: attrs.docxIndex }
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, copied))
    expect(await savedAnchor(editor, parsed)).toEqual(place)
  })

  it('a locked picture block aligned in the margin is dragged from where it is drawn', async () => {
    const { editor, parsed } = await open(
      anchored(align('margin', 'left'), align('margin', 'top'), '<wp:wrapNone/>').replace(
        'locked="0"',
        'locked="1"',
      ),
    )
    // drawn at the margin's top, 60 above its own paragraph
    drag(editor, { left: COLUMN, top: 40, line: 100, dx: 40, dy: 10 })
    expect(await savedAnchor(editor, parsed)).toEqual({ h: ['column', 40], v: ['paragraph', -50] })
  })

  const placed: [string, (ed: Editor) => void][] = [
    ['given a place in the Position gallery', (ed) => setPicturePlace(ed, 'left', 'top')],
    ['set in line with text', (ed) => setFloatingWrap(ed, null)],
    [
      'set in line with text on the Picture tab',
      ({ state, view }) => {
        const { pos } = picture(editor!)
        view.dispatch(setPictureAttrs(state.tr, pos, state.doc.nodeAt(pos)!, { imageWrap: null }))
      },
    ],
  ]
  it.each(placed)('a picture placed from the page, then %s, forgets the page', async (_, set) => {
    const { editor, parsed } = await open(anchored(offset('page', 120), offset('page', 200)))
    editor.view.dispatch(
      editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, picture(editor).pos)),
    )
    set(editor)
    drag(editor, { left: COLUMN, dx: 40, dy: 10 })
    expect(picture(editor).attrs).toMatchObject({ imageRelH: null, imageRelV: null })
    expect(await savedAnchor(editor, parsed)).toEqual({ h: ['column', 40], v: ['paragraph', 70] })
  })

  const kept: [string, (ed: Editor) => void][] = [
    ['its Position gallery place pressed again', (ed) => setPicturePlace(ed, 'left', 'top')],
    ['another text wrap', (ed) => setFloatingWrap(ed, 'tight-left')],
    ['Bring to Front', bringToFront],
  ]
  it.each(kept)('a picture aligned in the margin stays there through %s', async (_, press) => {
    const align = (value: string) => `relativeFrom="margin"><wp:align>${value}</wp:align>`
    const { editor, parsed } = await open(
      anchored(align('left'), align('top'), '<wp:wrapSquare wrapText="left"/>'),
    )
    editor.view.dispatch(
      editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, picture(editor).pos)),
    )
    const before = picture(editor).attrs.imageWrap
    press(editor)
    expect(picture(editor).attrs.imageWrap).not.toBe(before)
    expect(await savedAnchor(editor, parsed)).toEqual({
      h: ['margin', 'left'],
      v: ['margin', 'top'],
    })
  })

  // turned a quarter, a box of 100 × 60 is drawn 60 × 100 about the same centre
  it.each([
    ['right', 600, 100],
    ['center', 350, 100],
    ['right', 580, 60],
  ])('a text box aligned %s, drawn at %i, is dragged from there', async (align, left, width) => {
    const { editor, parsed } = await open(
      buildShapeParagraphXml({ prst: 'rect', withTextbox: true, id: 42 }).replace(
        '<wp:align>center</wp:align>',
        `<wp:align>${align}</wp:align>`,
      ),
    )
    expect(picture(editor).attrs.imageOffsetXEmu).toBeNull()
    drag(editor, { left, width, dx: -50 }, '.doc-textbox')
    const from = left + width / 2 - 50 - COLUMN
    expect((await savedAnchor(editor, parsed)).h).toEqual(['column', from - 50])
  })

  it('a new picture saves the place it is dragged to', async () => {
    const { editor, parsed } = await open('')
    const attrs = await rasterPictureAttrs(PNG, 'Image', { width: 100, height: 60 })
    editor.commands.insertContentAt(editor.state.doc.firstChild!.nodeSize, {
      type: 'docProtected',
      attrs: { docxIndex: null, blockType: 'image', ...attrs },
    })
    editor.view.dispatch(
      editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, picture(editor).pos)),
    )
    drag(editor, { left: COLUMN, dx: 40, dy: 10 })
    expect(await savedAnchor(editor, parsed)).toEqual({ h: ['column', 40], v: ['paragraph', 70] })
  })
})
