// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { imageSizeOf } from '@gladoffice/docs-core/editor/image-actions'
import { capturePictureTarget } from '../src/web-svelte/picture-edit-target'
vi.mock('@gladoffice/docs-core/editor/image-actions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gladoffice/docs-core/editor/image-actions')>()),
  imageSizeOf: vi.fn(),
}))
const editors: Editor[] = []
afterEach(() => {
  setActiveSubEditor(null)
  for (const editor of editors.splice(0)) if (!editor.isDestroyed) editor.destroy()
  vi.resetAllMocks()
  document.body.replaceChildren()
})
function imageEditor(original = true) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docProtected',
          attrs: {
            blockType: 'image',
            docxIndex: original ? 2 : null,
            imageDataUrl: 'data:image/png;base64,original',
            imageWidthPx: 200,
            imageHeightPx: 100,
            imageWrap: 'square',
            imageCrop: { l: 10000 },
            imageFillRect: { r: 1000 },
          },
        },
        { type: 'docParagraph', content: [{ type: 'text', text: 'Other selection' }] },
      ],
    },
  })
  editor.commands.setNodeSelection(0)
  editors.push(editor)
  return editor
}
it.each([true, false])(
  'picture replacement preserves image identity and is one undoable operation (original=%s)',
  async (original) => {
    vi.mocked(imageSizeOf).mockResolvedValue({ width: 40, height: 60 })
    const editor = imageEditor(original)
    const before = editor.getJSON()
    const target = capturePictureTarget(editor, { canEdit: () => true })
    expect(target.dataUrl).toBe('data:image/png;base64,original')
    expect(await target.apply('data:image/png;base64,new')).toBe(true)
    const attrs = editor.state.doc.firstChild!.attrs
    expect(attrs).toMatchObject({
      imageWidthPx: 200,
      imageHeightPx: 300,
      imageWrap: 'square',
      imageCrop: null,
      imageFillRect: null,
      docxIndex: original ? 2 : null,
    })
    expect(attrs[original ? 'imageReplace' : 'genImage']).toMatchObject({
      base64: 'new',
      mime: 'image/png',
    })
    if (!original) expect(attrs.genImage).toMatchObject({ widthPx: 200, heightPx: 300 })
    const after = editor.getJSON()
    expect(editor.commands.undo()).toBe(true)
    expect(editor.getJSON()).toEqual(before)
    expect(editor.commands.redo()).toBe(true)
    expect(editor.getJSON()).toEqual(after)
    expect(await target.apply('data:image/png;base64,again')).toBe(false)
  },
)
it.each([
  'selection',
  'document',
  'permission',
  'readonly',
  'destroy',
  'editor',
  'subeditor',
  'dispose',
])('picture replacement rejects stale targets before and after decode (%s)', async (reason) => {
  let resolve!: (value: { width: number; height: number }) => void
  vi.mocked(imageSizeOf).mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r
      }),
  )
  const owner = imageEditor()
  const other = imageEditor()
  let writable = true
  let current = owner
  const target = capturePictureTarget(owner, {
    canEdit: () => writable,
    currentEditor: () => current,
  })
  const before = owner.getJSON()
  const pending = target.apply('data:image/png;base64,new')
  if (reason === 'selection') owner.commands.setTextSelection(2)
  if (reason === 'document')
    owner.commands.setContent({ type: 'doc', content: [{ type: 'docParagraph' }] })
  if (reason === 'permission') writable = false
  if (reason === 'readonly') owner.setEditable(false)
  if (reason === 'destroy') owner.destroy()
  if (reason === 'editor') current = other
  if (reason === 'subeditor') setActiveSubEditor(other)
  if (reason === 'dispose') target.dispose()
  const changed = reason === 'document' ? owner.getJSON() : before
  resolve({ width: 50, height: 50 })
  expect(await pending).toBe(false)
  if (!owner.isDestroyed) expect(owner.getJSON()).toEqual(changed)
  const calls = vi.mocked(imageSizeOf).mock.calls.length
  expect(await target.apply('data:image/png;base64,new')).toBe(false)
  expect(imageSizeOf).toHaveBeenCalledTimes(calls)
})
it('a picture in the active editor takes attribute edits, not new bytes, and leaves the main document untouched', async () => {
  vi.mocked(imageSizeOf).mockResolvedValue({ width: 50, height: 50 })
  const owner = imageEditor()
  const sub = imageEditor()
  const before = owner.getJSON()
  setActiveSubEditor(sub)
  const target = capturePictureTarget(owner, { canEdit: () => true })
  expect(target.editor).toBe(sub)
  // new picture bytes stay with body pictures (docs-picture-tab-ui.md)
  expect(target.newBytes).toBe(false)
  expect(await target.apply('data:image/jpeg;base64,new')).toBe(false)
  expect(sub.state.doc.firstChild!.attrs.imageReplace).toBeFalsy()
  expect(target.update({ imageFlipH: true })).toBe(true)
  expect(sub.state.doc.firstChild!.attrs.imageFlipH).toBe(true)
  expect(owner.getJSON()).toEqual(before)
})
it('picture replacement rejects non-images, malformed data, bad dimensions and decoding failures', async () => {
  const editor = imageEditor()
  editor.commands.setTextSelection(2)
  const missing = capturePictureTarget(editor, { canEdit: () => true })
  expect(missing.dataUrl).toBe(null)
  expect(await missing.apply('data:image/png;base64,new')).toBe(false)
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)))
  const target = capturePictureTarget(editor, { canEdit: () => true })
  expect(await target.apply('https://example.com/image.png')).toBe(false)
  vi.mocked(imageSizeOf).mockResolvedValueOnce({ width: 0, height: 50 })
  expect(await target.apply('data:image/png;base64,new')).toBe(false)
  vi.mocked(imageSizeOf).mockRejectedValueOnce(new Error('decode'))
  expect(await target.apply('data:image/png;base64,new')).toBe(false)
  expect(editor.state.doc.firstChild!.attrs.imageDataUrl).toBe('data:image/png;base64,original')
})

it('picture replacement isolates undo from preceding edits and applies only once during decoding', async () => {
  const editor = imageEditor()
  editor.commands.updateAttributes('docProtected', { imageWrap: 'front' })
  const previousEdit = editor.getJSON()
  let resolve!: (value: { width: number; height: number }) => void
  vi.mocked(imageSizeOf).mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r
      }),
  )
  const target = capturePictureTarget(editor, { canEdit: () => true })
  const first = target.apply('data:image/png;base64,new')
  expect(await target.apply('data:image/png;base64,duplicate')).toBe(false)
  expect(imageSizeOf).toHaveBeenCalledTimes(1)
  resolve({ width: 20, height: 30 })
  expect(await first).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(previousEdit)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.firstChild!.attrs.imageWrap).toBe('square')
})

it('picture attribute updates share the captured target guard and isolate undo', () => {
  const editor = imageEditor()
  const target = capturePictureTarget(editor, { canEdit: () => true })
  expect(target.update({ imageFlipH: true })).toBe(true)
  expect(editor.state.doc.firstChild!.attrs.imageFlipH).toBe(true)
  expect(target.update({ imageFlipV: true })).toBe(false)
  const stale = capturePictureTarget(editor, { canEdit: () => true })
  editor.commands.setTextSelection(2)
  expect(stale.update({ imageFlipV: true })).toBe(false)
  editor.commands.undo()
  expect(editor.state.doc.firstChild!.attrs.imageFlipH).toBe(false)
})

it('a run picture is a picture target in the document and for the linked tab', () => {
  const xml =
    '<w:drawing><wp:inline><wp:extent cx="190500" cy="190500"/><a:graphic><a:graphicData>' +
    '<pic:pic><pic:spPr><a:xfrm><a:ext cx="190500" cy="190500"/></a:xfrm></pic:spPr></pic:pic>' +
    '</a:graphicData></a:graphic></wp:inline></w:drawing>'
  const run = {
    type: 'docInlineImage',
    attrs: { dataUrl: 'data:image/png;base64,run', widthPx: 20, heightPx: 20, xml },
  }
  const content = [{ type: 'docParagraph', content: [{ type: 'text', text: 'Logo ' }, run] }]
  const make = () => {
    const editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: editorExtensions,
      content: { type: 'doc', content },
    })
    editor.commands.setNodeSelection(6)
    editors.push(editor)
    return editor
  }
  const editor = make()
  const target = capturePictureTarget(editor, { canEdit: () => true })
  expect(target.dataUrl).toBe('data:image/png;base64,run')
  expect(target.update({ imageFlipH: true })).toBe(true)
  expect(editor.state.doc.firstChild!.child(1).attrs.xml).toContain('flipH="1"')
  expect(target.newBytes).toBe(true)
  // a text box or header editor holding the picture: its attributes edit there, but no new
  // bytes and no linked tab (docs-picture-tab-ui.md)
  const box = make()
  setActiveSubEditor(box)
  const inBox = capturePictureTarget(editor, { canEdit: () => true })
  expect(inBox.editor).toBe(box)
  expect(inBox.dataUrl).toBe('data:image/png;base64,run')
  expect(inBox.newBytes).toBe(false)
})
