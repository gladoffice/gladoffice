// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Linked tab (docs/spec/image-editor.md, Linked tab): a picture of the document edited in
// its own tab comes back as one undoable change.
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import type { EditorLink, OfficeFile } from '@gladoffice/platform'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { imageSizeOf } from '@gladoffice/docs-core/editor/image-actions'
import { freshDragCopy, noteDrop } from '@gladoffice/docs-core/editor/drag-copy'
import { drawingRunImage } from '@gladoffice/docx-engine'
import { openLinkedPicture } from '../src/web-svelte/linked-picture'

vi.mock('@gladoffice/docs-core/editor/image-actions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gladoffice/docs-core/editor/image-actions')>()),
  imageSizeOf: vi.fn(async () => ({ width: 40, height: 20 })),
}))
const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) if (!editor.isDestroyed) editor.destroy()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

function imageEditor() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        { type: 'docParagraph', content: [{ type: 'text', text: 'Before' }] },
        {
          type: 'docProtected',
          attrs: {
            blockType: 'image',
            docxIndex: 2,
            imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
            imageWidthPx: 200,
            imageHeightPx: 100,
            imageWrap: 'square',
          },
        },
        { type: 'docParagraph', content: [{ type: 'text', text: 'After' }] },
      ],
    },
  })
  editors.push(editor)
  return editor
}
const pictureAt = (editor: Editor) => {
  let found: Record<string, unknown> | undefined
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'docProtected' && node.attrs.blockType === 'image') found = node.attrs
  })
  return found
}

it('Docs replaces the linked picture as one undoable change', async () => {
  const editor = imageEditor()
  const position = editor.state.doc.firstChild!.nodeSize
  const opened: { file: OfficeFile; link: EditorLink }[] = []
  await openLinkedPicture({
    openLinked: (file, link) => void opened.push({ file, link }),
    editor,
    position,
    src: pictureAt(editor)!.imageDataUrl as string,
    name: 'Picture',
    canEdit: () => true,
  })
  const [{ file, link }] = opened as [(typeof opened)[0]]
  expect(file).toMatchObject({ name: 'Picture.png', mimeType: 'image/png' })
  expect(link.label).toBe('Picture.png')

  // the document was edited meanwhile, before the picture: Save still finds it
  editor.commands.insertContentAt(0, {
    type: 'docParagraph',
    content: [{ type: 'text', text: 'New' }],
  })
  const edited = editor.getJSON()
  const saved = { ...file, bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/png' }
  expect(await link.save(saved)).toBe('saved')
  expect(imageSizeOf).toHaveBeenCalledWith('data:image/png;base64,AQID')
  expect(pictureAt(editor)).toMatchObject({
    imageWidthPx: 200,
    imageHeightPx: 100,
    imageWrap: 'square',
    imageReplace: { base64: 'AQID', mime: 'image/png' },
  })
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(edited)

  // the picture is gone; undoing the deletion makes Save work again
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'docProtected') at = pos
  })
  editor.commands.deleteRange({ from: at, to: at + editor.state.doc.nodeAt(at)!.nodeSize })
  expect(pictureAt(editor)).toBeUndefined()
  expect(await link.save(saved)).toBe('gone')
  expect(editor.commands.undo()).toBe(true)
  expect(await link.save(saved)).toBe('saved')
  expect(pictureAt(editor)!.imageReplace).toMatchObject({ base64: 'AQID' })

  // from the modal: its picture and changes
  await openLinkedPicture({
    openLinked: (file, link) => void opened.push({ file, link }),
    editor,
    position: at,
    src: 'data:image/png;base64,AA==',
    name: 'Picture',
    canEdit: () => true,
    from: { blob: new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' }), unsaved: true },
  })
  expect(opened[1]!.file).toMatchObject({ name: 'Picture.jpg', mimeType: 'image/jpeg' })
  expect(opened[1]!.link.unsaved).toBe(true)
})

it('Docs a run picture saved from the linked tab replaces it as one undoable change', async () => {
  const xml =
    '<w:drawing><wp:inline><wp:extent cx="190500" cy="190500"/><a:graphic><a:graphicData>' +
    '<pic:pic><pic:blipFill><a:blip r:embed="rId9"/></pic:blipFill><pic:spPr><a:xfrm>' +
    '<a:ext cx="190500" cy="190500"/></a:xfrm></pic:spPr></pic:pic></a:graphicData></a:graphic>' +
    '</wp:inline></w:drawing>'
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
            {
              type: 'docInlineImage',
              attrs: { dataUrl: 'data:image/png;base64,run', widthPx: 20, heightPx: 20, xml },
            },
          ],
        },
      ],
    },
  })
  editors.push(editor)
  const opened: { file: OfficeFile; link: EditorLink }[] = []
  await openLinkedPicture({
    openLinked: (file, link) => void opened.push({ file, link }),
    editor,
    position: 6,
    src: 'data:image/png;base64,run',
    name: 'Picture',
    canEdit: () => true,
  })
  // the document was edited meanwhile, before the picture: Save still finds it
  editor.commands.insertContentAt(1, 'New ')
  // and typed right in front of it, at its own place
  editor.commands.insertContentAt(10, 'by ')
  const edited = editor.getJSON()
  const { file, link } = opened[0]!
  expect(await link.save({ ...file, bytes: new Uint8Array([1, 2, 3]) })).toBe('saved')
  const run = editor.state.doc.firstChild!.child(1)
  expect(run.type.name).toBe('docInlineImage')
  expect(run.attrs).toMatchObject({
    dataUrl: 'data:image/png;base64,AQID',
    replace: { base64: 'AQID', mime: 'image/png' },
    xml: expect.stringContaining('r:embed="rId9"'),
  })
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(edited)
})

/** two run pictures side by side in the first of two paragraphs, the first opened in a tab */
async function twoRunPictures() {
  const xml =
    '<w:drawing><wp:inline><wp:extent cx="190500" cy="190500"/><a:graphic><a:graphicData>' +
    '<pic:pic><pic:spPr><a:xfrm><a:ext cx="190500" cy="190500"/></a:xfrm></pic:spPr></pic:pic>' +
    '</a:graphicData></a:graphic></wp:inline></w:drawing>'
  const run = (name: string) => ({
    type: 'docInlineImage',
    attrs: { dataUrl: `data:image/png;base64,${name}`, widthPx: 20, heightPx: 20, xml },
  })
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        { type: 'docParagraph', content: [run('one'), run('two')] },
        { type: 'docParagraph', content: [{ type: 'text', text: 'Next' }] },
      ],
    },
  })
  editors.push(editor)
  const opened: { file: OfficeFile; link: EditorLink }[] = []
  await openLinkedPicture({
    openLinked: (file, link) => void opened.push({ file, link }),
    editor,
    position: 1,
    src: 'data:image/png;base64,one',
    name: 'Picture',
    canEdit: () => true,
  })
  const { file, link } = opened[0]!
  return { editor, save: () => link.save({ ...file, bytes: new Uint8Array([1, 2, 3]) }) }
}

const dataUrls = (editor: Editor) => {
  const out: string[] = []
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'docInlineImage') out.push(String(node.attrs.dataUrl))
  })
  return out
}

it('Docs a deleted linked picture is gone even when another picture takes its place', async () => {
  const { editor, save } = await twoRunPictures()
  editor.commands.deleteRange({ from: 1, to: 2 })
  expect(await save()).toBe('gone')
  expect(dataUrls(editor)).toEqual(['data:image/png;base64,two'])
  expect(editor.commands.undo()).toBe(true)
  expect(await save()).toBe('saved')
  expect(dataUrls(editor)).toEqual(['data:image/png;base64,AQID', 'data:image/png;base64,two'])
})

/** a floating run picture beside another in the first of two paragraphs, opened in a tab, and
 *  dragged down through the run picture plugin's mousedown and mouseup */
async function draggedPicture() {
  const xml =
    '<w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" ' +
    'relativeHeight="251659264" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
    '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset>' +
    '</wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset>' +
    '</wp:positionV><wp:extent cx="190500" cy="190500"/><wp:wrapSquare wrapText="bothSides"/>' +
    '<a:graphic><a:graphicData><pic:pic><pic:spPr><a:xfrm><a:ext cx="190500" cy="190500"/>' +
    '</a:xfrm></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing>'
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
            { type: 'docInlineImage', attrs: drawingRunImage(xml, 'data:image/png;base64,run') },
            {
              type: 'docInlineImage',
              attrs: { dataUrl: 'data:image/png;base64,two', widthPx: 20, heightPx: 20 },
            },
          ],
        },
        { type: 'docParagraph', content: [{ type: 'text', text: 'Next' }] },
      ],
    },
  })
  editors.push(editor)
  const opened: { file: OfficeFile; link: EditorLink }[] = []
  await openLinkedPicture({
    openLinked: (file, link) => void opened.push({ file, link }),
    editor,
    position: 6,
    src: 'data:image/png;base64,run',
    name: 'Picture',
    canEdit: () => true,
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 100,
    top: 50,
    width: 20,
    height: 20,
  } as DOMRect)
  const next = editor.state.doc.firstChild!.nodeSize
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: next + 2, inside: -1 })
  const img = editor.view.dom.querySelector('img')!
  // jsdom has no hit testing (the behind-text picture search asks it)
  Object.assign(document, { caretRangeFromPoint: () => null, elementsFromPoint: () => [] })
  img.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 0, clientY: 0 }))
  delete (document as { caretRangeFromPoint?: unknown }).caretRangeFromPoint
  delete (document as { elementsFromPoint?: unknown }).elementsFromPoint
  window.dispatchEvent(new MouseEvent('mouseup', { clientX: 0, clientY: 200 }))
  await vi.dynamicImportSettled()
  // each picture's paragraph ('first' or 'next') and name, 'saved' once Save replaced it
  const where = () => {
    const out: string[] = []
    editor.state.doc.forEach((paragraph, _, index) =>
      paragraph.forEach((child) => {
        if (child.type.name !== 'docInlineImage') return
        const name = child.attrs.replace ? 'saved' : String(child.attrs.dataUrl).split(',')[1]
        out.push(`${index ? 'next' : 'first'} ${name}`)
      }),
    )
    return out
  }
  const { file, link } = opened[0]!
  return { editor, where, save: () => link.save({ ...file, bytes: new Uint8Array([1, 2, 3]) }) }
}

it("Docs a run picture's linked tab follows it when a move takes it to another paragraph", async () => {
  const { where, save } = await draggedPicture()
  expect(where()).toEqual(['first two', 'next run'])
  expect(await save()).toBe('saved')
  expect(where()).toEqual(['first two', 'next saved'])
})

it("Docs a run picture's linked tab follows it when its drag is undone", async () => {
  const { editor, where, save } = await draggedPicture()
  expect(where()).toEqual(['first two', 'next run'])
  expect(editor.commands.undo()).toBe(true)
  expect(await save()).toBe('saved')
  expect(where()).toEqual(['first saved', 'first two'])
})

it("Docs a run picture's linked tab follows it when its drag is undone and redone", async () => {
  const { editor, where, save } = await draggedPicture()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.commands.redo()).toBe(true)
  expect(await save()).toBe('saved')
  expect(where()).toEqual(['first two', 'next saved'])
})

it('Docs a deleted linked picture stays gone when another picture is pasted at its place', async () => {
  const { editor, save } = await twoRunPictures()
  const other = editor.state.doc.nodeAt(2)!
  editor.commands.deleteRange({ from: 1, to: 2 })
  editor.view.dispatch(editor.state.tr.insert(1, other.type.create({ ...other.attrs })))
  expect(await save()).toBe('gone')
})

it('Docs a deleted linked picture stays gone when an identical copy is pasted at its place', async () => {
  const { editor, save } = await twoRunPictures()
  const opened = editor.state.doc.nodeAt(1)!
  editor.commands.deleteRange({ from: 1, to: 2 })
  editor.view.dispatch(editor.state.tr.insert(1, opened.type.create({ ...opened.attrs })))
  expect(await save()).toBe('gone')
  expect(dataUrls(editor)).toEqual(['data:image/png;base64,one', 'data:image/png;base64,two'])
})

it('Docs a Ctrl-drag copy of a linked picture leaves the link on the original', async () => {
  const { editor, save } = await twoRunPictures()
  // the document editor's props (document-editor.svelte.ts), and ProseMirror's own drop
  const { view } = editor
  view.setProps({ handleDOMEvents: { drop: noteDrop }, transformPasted: freshDragCopy })
  const end = editor.state.doc.content.size - 1
  vi.spyOn(view, 'posAtCoords').mockReturnValue({ pos: end, inside: -1 })
  const picked = NodeSelection.create(editor.state.doc, 1)
  view.dragging = { slice: picked.content(), move: false, node: picked } as typeof view.dragging
  const drop = new Event('drop', { bubbles: true, cancelable: true })
  Object.assign(drop, { dataTransfer: {}, ctrlKey: true, altKey: true, clientX: 0, clientY: 0 })
  view.dom.dispatchEvent(drop)
  expect(dataUrls(editor)).toEqual([
    'data:image/png;base64,one',
    'data:image/png;base64,two',
    'data:image/png;base64,one',
  ])
  editor.commands.deleteRange({ from: 1, to: 2 })
  // the copy moved, as a drag moves it: out, and in again as the same node object
  const copy = editor.state.doc.nodeAt(2)!
  editor.view.dispatch(editor.state.tr.delete(2, 3).insert(1, copy))
  expect(await save()).toBe('gone')
  expect(editor.commands.undo()).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(await save()).toBe('saved')
  expect(dataUrls(editor)).toEqual([
    'data:image/png;base64,AQID',
    'data:image/png;base64,two',
    'data:image/png;base64,one',
  ])
})
