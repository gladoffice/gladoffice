// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Linked tab (docs/spec/image-editor.md, Linked tab): a picture of the document edited in
// its own tab comes back as one undoable change.
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import type { EditorLink, OfficeFile } from '@gladoffice/platform'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { imageSizeOf } from '@gladoffice/docs-core/editor/image-actions'
import { PICTURE_MOVED } from '@gladoffice/docs-core/editor/run-picture'
import { openLinkedPicture } from '../src/web-svelte/linked-picture'

vi.mock('@gladoffice/docs-core/editor/image-actions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gladoffice/docs-core/editor/image-actions')>()),
  imageSizeOf: vi.fn(async () => ({ width: 40, height: 20 })),
}))
const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) if (!editor.isDestroyed) editor.destroy()
  document.body.replaceChildren()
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

it("Docs a run picture's linked tab follows it when a move takes it to another paragraph", async () => {
  const { editor, save } = await twoRunPictures()
  // as a drag into the next paragraph does it (run-picture-move.ts): out, and in at its start
  const node = editor.state.doc.nodeAt(1)!
  const tr = editor.state.tr.delete(1, 2)
  const to = tr.mapping.map(4) + 1
  tr.insert(to, node).setMeta(PICTURE_MOVED, { from: 1, to })
  editor.view.dispatch(tr)
  expect(await save()).toBe('saved')
  expect(dataUrls(editor)).toEqual(['data:image/png;base64,two', 'data:image/png;base64,AQID'])
})

it('Docs a deleted linked picture is gone even when another picture takes its place', async () => {
  const { editor, save } = await twoRunPictures()
  editor.commands.deleteRange({ from: 1, to: 2 })
  expect(await save()).toBe('gone')
  expect(dataUrls(editor)).toEqual(['data:image/png;base64,two'])
  expect(editor.commands.undo()).toBe(true)
  expect(await save()).toBe('saved')
  expect(dataUrls(editor)).toEqual(['data:image/png;base64,AQID', 'data:image/png;base64,two'])
})

it("Docs a run picture's linked tab follows it back when its move is undone", async () => {
  const { editor, save } = await twoRunPictures()
  const node = editor.state.doc.nodeAt(1)!
  const tr = editor.state.tr.delete(1, 2)
  const to = tr.mapping.map(4) + 1
  tr.insert(to, node).setMeta(PICTURE_MOVED, { from: 1, to })
  editor.view.dispatch(tr)
  expect(editor.commands.undo()).toBe(true)
  expect(await save()).toBe('saved')
  expect(dataUrls(editor)).toEqual(['data:image/png;base64,AQID', 'data:image/png;base64,two'])
})

it('Docs a deleted linked picture stays gone when another picture is pasted at its place', async () => {
  const { editor, save } = await twoRunPictures()
  const other = editor.state.doc.nodeAt(2)!
  editor.commands.deleteRange({ from: 1, to: 2 })
  editor.view.dispatch(editor.state.tr.insert(1, other.type.create({ ...other.attrs })))
  expect(await save()).toBe('gone')
})
